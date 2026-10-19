import { DataError, parseCsv } from '../detective/engine'

export const UPLOAD_LIMITS = { bytes: 1_000_000, rows: 5000 }
export type Currency = 'INR' | 'USD' | 'EUR' | 'GBP'
export type UploadInput = {
  file: { name: string; text: string }
  mapping: { eventId: string; amount: string; orderId?: string; kind?: string; currency?: string }
  currency: Currency
  units: 'major' | 'minor'
}
export type ImportedRow = { eventId: string; orderId: string; amount: number | null; kind: 'payment' | 'refund'; issues: string[]; raw: Record<string, string> }
export type ImportedData = { rows: ImportedRow[]; currency: Currency; filename: string }

export function amountToMinor(value: string, units: UploadInput['units']): number | null {
  if (value.length > 30) return null
  const match = value.trim().match(units === 'major' ? /^([+-]?)(\d+)(?:\.(\d{1,2}))?$/ : /^([+-]?)(\d+)$/)
  if (!match) return null
  const amount = (match[1] === '-' ? -BigInt(1) : BigInt(1)) * (BigInt(match[2]) * (units === 'major' ? BigInt(100) : BigInt(1)) + (units === 'major' ? BigInt((match[3] || '').padEnd(2, '0')) : BigInt(0)))
  return amount >= -BigInt(1_000_000_000_000) && amount <= BigInt(1_000_000_000_000) ? Number(amount) : null
}

export function importData(input: UploadInput): ImportedData {
  if (new TextEncoder().encode(input.file.text).length > UPLOAD_LIMITS.bytes) throw new DataError('Keep the CSV below 1 MB.')
  const table = parseCsv(input.file)
  if (table.rows.length > UPLOAD_LIMITS.rows) throw new DataError('Use at most 5,000 data rows per CSV.')
  const fields = Object.values(input.mapping).filter(Boolean)
  if (fields.some(column => !table.columns.includes(column))) throw new DataError('Choose columns that exist in this CSV.')
  if (!input.mapping.eventId || !input.mapping.amount || input.mapping.eventId === input.mapping.amount) throw new DataError('Map separate transaction ID and amount columns.')
  if (!['INR', 'USD', 'EUR', 'GBP'].includes(input.currency) || !['major', 'minor'].includes(input.units)) throw new DataError('Choose a supported currency and amount unit.')
  const rows: ImportedRow[] = table.rows.map((raw, index) => {
    const issues: string[] = []
    const eventId = raw[input.mapping.eventId]
    if (!eventId || eventId.length > 120) issues.push('Transaction ID is missing or exceeds 120 characters.')
    let amount = amountToMinor(raw[input.mapping.amount], input.units)
    if (amount === null) issues.push(`Invalid amount: use plain numbers with ${input.units === 'major' ? 'at most two decimal places' : 'whole minor units'}, without currency symbols or thousands separators.`)
    const kindValue = input.mapping.kind ? raw[input.mapping.kind].toLowerCase() : ''
    const kind = input.mapping.kind ? kindValue === 'refund' ? 'refund' : 'payment' : amount !== null && amount < 0 ? 'refund' : 'payment'
    if (input.mapping.kind && !['payment', 'refund'].includes(kindValue)) issues.push('Type must be payment or refund.')
    if (amount !== null && kind === 'refund') amount = -Math.abs(amount)
    if (amount !== null && kind === 'payment' && amount < 0) issues.push('A payment cannot have a negative amount. Use refund or omit the type mapping to infer from the sign.')
    if (input.mapping.currency && raw[input.mapping.currency].toUpperCase() !== input.currency) issues.push(`Currency must be ${input.currency}; mixed currencies cannot be summed.`)
    const orderId = input.mapping.orderId ? raw[input.mapping.orderId] : eventId
    if (orderId.length > 120) issues.push('Order ID exceeds 120 characters.')
    return { eventId: eventId || `[missing ID, row ${index + 2}]`, orderId, amount, kind, issues, raw }
  })
  const groups = new Map<string, ImportedRow[]>()
  for (const row of rows) { const group = groups.get(row.eventId) || []; group.push(row); groups.set(row.eventId, group) }
  for (const group of groups.values()) {
    if (group.length < 2) continue
    const first = group[0]
    // Do not choose an arbitrary winner when the same key has inconsistent values.
    if (group.some(row => row.amount !== first.amount || row.kind !== first.kind || row.orderId !== first.orderId || row.issues.length > 0)) {
      for (const row of group) row.issues.push('Conflicting transaction ID: repeated IDs must have the same amount, order and type. Correct the CSV and import again.')
    }
  }
  return { rows, currency: input.currency, filename: input.file.name }
}

export const templateCSV = 'transaction_id,order_id,amount,type,currency\nTX-1001,ORD-101,1499.50,payment,INR\nTX-1002,ORD-102,799.00,payment,INR\nTX-1001,ORD-101,1499.50,payment,INR\nTX-1003,ORD-101,299.50,refund,INR\nTX-1004,ORD-103,250.00,payment,INR\n'

/** Quote every cell and neutralize spreadsheet formulas in untrusted text. */
export function csvText(headers: string[], rows: (string | number)[][]) {
  const cell = (value: string | number) => {
    let text = String(value)
    if (typeof value === 'string' && /^[\t\r\n ]*[=+@-]/.test(text)) text = "'" + text
    return '"' + text.replace(/"/g, '""') + '"'
  }
  return [headers, ...rows].map(row => row.map(cell).join(',')).join('\r\n') + '\r\n'
}
