export const LIMITS = { files: 2, characters: 1_800_000, rows: 10_000, columns: 40 }
export type CsvFile = { name: string; text: string }
export type Table = { name: string; columns: string[]; rows: Record<string, string>[] }
export type Mapping = { period: string; metric: string; segments: string[]; amount?: string; rate?: string }
export type Investigation = { files: CsvFile[]; join?: { leftKey: string; rightKey: string }; mapping: Mapping; baseline: string; comparison: string; question: string }
export type Evidence = { id: string; label: string; detail: string }
export type Segment = { dimension: string; value: string; before: number; after: number; delta: number; change: number | null; beforeRows: number; afterRows: number }
export type Report = {
  metric: string; baseline: string; comparison: string; before: number; after: number; delta: number; change: number | null;
  beforeRows: number; afterRows: number; totalRows: number; excludedRows: number; duplicateRows: number; unmatchedRows: number;
  trend: { period: string; total: number; rows: number }[]; segments: Segment[]; evidence: Evidence[]; warnings: string[];
  adjustment: null | { before: number; after: number; delta: number; change: number | null; discrepancy: number; mismatches: number; formula: string };
}
export class DataError extends Error {}

/** RFC-style quoted fields, embedded newlines and escaped double quotes. No code execution. */
export function parseCsv(file: CsvFile): Table {
  const text = file.text.replace(/^\uFEFF/, '')
  if (!text.trim()) throw new DataError(`${file.name} is empty.`)
  if (text.length > LIMITS.characters) throw new DataError('Keep the combined CSV files below 1.8 million characters.')
  const firstLine = text.split(/\r?\n/, 1)[0]
  const separators = [',', '\t', ';']
  // Only count separators outside quoted header cells.
  const counts = separators.map(separator => { let quoted = false, count = 0; for (let i = 0; i < firstLine.length; i++) { if (firstLine[i] === '"') { if (quoted && firstLine[i + 1] === '"') i++; else quoted = !quoted } else if (!quoted && firstLine[i] === separator) count++ } return count })
  const delimiter = separators[counts.indexOf(Math.max(...counts))]
  const records: string[][] = []; let record: string[] = [], field = '', quoted = false, closed = false
  function endField() { record.push(field.trim()); field = ''; closed = false; if (record.length > LIMITS.columns) throw new DataError(`Use at most ${LIMITS.columns} columns.`) }
  function endRecord() { endField(); if (record.some(value => value !== '')) records.push(record); record = []; if (records.length > LIMITS.rows + 1) throw new DataError(`Use at most ${LIMITS.rows.toLocaleString()} rows per CSV.`) }
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (quoted) { if (char === '"') { if (text[i + 1] === '"') { field += '"'; i++ } else { quoted = false; closed = true } } else field += char; continue }
    if (char === delimiter) endField()
    else if (char === '\n' || char === '\r') { if (char === '\r' && text[i + 1] === '\n') i++; endRecord() }
    else if (char === '"') { if (field.length || closed) throw new DataError(`Malformed quote in ${file.name}.`); quoted = true }
    else { if (closed && char.trim()) throw new DataError(`Unexpected text after a closing quote in ${file.name}.`); if (!closed) field += char }
  }
  if (quoted) throw new DataError(`Unclosed quoted field in ${file.name}.`)
  if (field.length || record.length || closed) endRecord()
  const columns = records.shift() || []
  if (!columns.length || columns.some(column => !column) || new Set(columns).size !== columns.length) throw new DataError(`${file.name} needs unique, non-empty column headers.`)
  if (columns.some(column => column.length > 100)) throw new DataError('Column names must be under 100 characters.')
  if (!records.length) throw new DataError(`${file.name} has headers but no data rows.`)
  if (records.some(row => row.length !== columns.length)) throw new DataError(`A row in ${file.name} has a different number of fields from the header. Check its delimiters and quotes.`)
  return { name: file.name, columns, rows: records.map(row => Object.fromEntries(columns.map((column, i) => [column, row[i]]))) }
}

export function prepareTables(files: CsvFile[], join?: Investigation['join']) {
  if (!files.length || files.length > LIMITS.files) throw new DataError('Upload one main CSV and, optionally, one lookup CSV.')
  if (files.reduce((sum, file) => sum + file.text.length, 0) > LIMITS.characters) throw new DataError('Keep the combined CSV files below 1.8 million characters.')
  const main = parseCsv(files[0]); let unmatchedRows = 0
  if (files.length === 1) return { ...main, unmatchedRows }
  const lookup = parseCsv(files[1])
  if (!join || !main.columns.includes(join.leftKey) || !lookup.columns.includes(join.rightKey)) throw new DataError('Choose matching join columns for the main and lookup CSVs.')
  const index = new Map<string, Record<string, string>>()
  for (const row of lookup.rows) { const key = row[join.rightKey]; if (!key || index.has(key)) throw new DataError('Lookup join keys must be unique and non-empty. Duplicate keys would multiply your sales rows.'); index.set(key, row) }
  const extra = lookup.columns.filter(column => column !== join.rightKey)
  const lookupNames = extra.map(column => main.columns.includes(column) ? `lookup.${column}` : column)
  if (lookupNames.some(column => main.columns.includes(column)) || new Set(lookupNames).size !== lookupNames.length) throw new DataError('The lookup has ambiguous column names. Rename the overlapping columns.')
  const rows = main.rows.map(row => {
    const match = index.get(row[join.leftKey]); if (!match) unmatchedRows++
    return Object.assign(Object.create(null), row, Object.fromEntries(extra.map((column, i) => [lookupNames[i], match?.[column] ?? ''])))
  })
  return { name: main.name, columns: [...main.columns, ...lookupNames], rows, unmatchedRows }
}

export function numeric(value: string | undefined): number | null {
  const trimmed = value?.trim() || ''
  if (!trimmed || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(trimmed)) return null
  const number = Number(trimmed)
  return Number.isFinite(number) && Math.abs(number) <= 1e12 ? number : null
}
export function periodOf(value: string) {
  // ISO dates and timestamps are grouped by calendar month; other labels remain literal.
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:$|T\d{2}:\d{2})/.exec(value)
  if (match) {
    const year = Number(match[1]), month = Number(match[2]), day = Number(match[3])
    const date = new Date(Date.UTC(year, month - 1, day))
    return year >= 1000 && date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? value.slice(0, 7) : ''
  }
  return value
}
const change = (before: number, after: number) => before === 0 ? null : (after - before) / Math.abs(before) * 100
const rounded = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100
export function formatNumber(value: number) { return new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(value) }
export function analyze(input: Investigation): Report {
  const table = prepareTables(input.files, input.join)
  const { mapping, baseline, comparison } = input
  if (!baseline || !comparison || baseline === comparison) throw new DataError('Choose two different periods to compare.')
  const selected = [mapping.period, mapping.metric, ...mapping.segments, mapping.amount, mapping.rate].filter(Boolean) as string[]
  if (selected.some(column => !table.columns.includes(column))) throw new DataError('A selected column is missing. Check your column mapping.')
  if (mapping.period === mapping.metric || new Set(mapping.segments).size !== mapping.segments.length || mapping.segments.length > 3) throw new DataError('Choose a distinct period and metric, with up to three different segment columns.')
  if (Boolean(mapping.amount) !== Boolean(mapping.rate)) throw new DataError('Select both amount and rate to check a conversion.')
  let before = 0, after = 0, beforeRows = 0, afterRows = 0, excludedRows = 0, duplicateRows = 0, adjustedBefore = 0, adjustedAfter = 0, incompleteAdjustment = false, mismatches = 0
  const seen = new Set<string>(), trend = new Map<string, { total: number; rows: number }>(), groups = new Map<string, Segment>()
  const warnings: string[] = []
  for (const row of table.rows) {
    const fingerprint = JSON.stringify(table.columns.map(column => row[column])); if (seen.has(fingerprint)) duplicateRows++; seen.add(fingerprint)
    const period = periodOf(row[mapping.period]), metric = numeric(row[mapping.metric])
    if (!period || metric === null) { excludedRows++; continue }
    const bucket = trend.get(period) || { total: 0, rows: 0 }; bucket.total += metric; bucket.rows++; trend.set(period, bucket)
    if (period !== baseline && period !== comparison) continue
    const isBefore = period === baseline
    if (isBefore) { before += metric; beforeRows++ } else { after += metric; afterRows++ }
    for (const dimension of mapping.segments) {
      const value = row[dimension] || '(missing)', key = JSON.stringify([dimension, value])
      const segment = groups.get(key) || { dimension, value, before: 0, after: 0, delta: 0, change: null, beforeRows: 0, afterRows: 0 }
      if (isBefore) { segment.before += metric; segment.beforeRows++ } else { segment.after += metric; segment.afterRows++ }; groups.set(key, segment)
    }
    if (mapping.amount && mapping.rate) {
      const amount = numeric(row[mapping.amount]), rate = numeric(row[mapping.rate])
      if (amount === null || rate === null || rate <= 0) incompleteAdjustment = true
      else { const normalized = amount * rate; if (!Number.isFinite(normalized) || Math.abs(normalized) > 1e15) throw new DataError('Conversion values are too large. Check the selected amount and rate.'); if (isBefore) adjustedBefore += normalized; else adjustedAfter += normalized; if (Math.abs(normalized - metric) > Math.max(.02, Math.abs(normalized) * .0001)) mismatches++ }
    }
  }
  if (!beforeRows || !afterRows) throw new DataError('Both periods need at least one valid numeric metric row.')
  if (trend.size > 240) throw new DataError('Choose a date/month column or a period column with at most 240 distinct values.')
  if (groups.size > 1500) throw new DataError('The segment columns have too many values. Choose categories such as region or channel instead of IDs.')
  const unmatchedRows = table.unmatchedRows
  if (excludedRows) warnings.push(`${excludedRows} rows with missing/invalid periods or non-numeric metrics were excluded from all totals.`)
  if (duplicateRows) warnings.push(`${duplicateRows} exact duplicate rows detected; retained in the analysis. Decide whether they represent valid repeat transactions.`)
  if (unmatchedRows) warnings.push(`${unmatchedRows} main rows have no lookup match. Missing lookup values remain blank.`)
  if (incompleteAdjustment) warnings.push('Conversion check unavailable: at least one included row has a missing amount, missing rate, or non-positive rate. No partial adjusted total is shown.')
  warnings.push('Totals are sums, not averages or rates. Unequal period coverage and row counts can affect comparisons. Segment contributions describe arithmetic changes, not causal proof.')
  const segments = [...groups.values()].map(segment => ({ ...segment, delta: segment.after - segment.before, change: change(segment.before, segment.after) })).sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
  const adjustment = mapping.amount && mapping.rate && !incompleteAdjustment ? { before: adjustedBefore, after: adjustedAfter, delta: adjustedAfter - adjustedBefore, change: change(adjustedBefore, adjustedAfter), discrepancy: (after - before) - (adjustedAfter - adjustedBefore), mismatches, formula: `${mapping.amount} × ${mapping.rate}` } : null
  const evidence: Evidence[] = [
    { id: 'M1', label: 'Reported metric', detail: `${mapping.metric}: ${baseline}=${formatNumber(before)} (${beforeRows} rows); ${comparison}=${formatNumber(after)} (${afterRows} rows); delta=${formatNumber(after - before)}; change=${change(before, after) === null ? 'undefined (zero baseline)' : rounded(change(before, after)!)}%.` },
    { id: 'Q1', label: 'Data quality', detail: `${table.rows.length} main rows; ${excludedRows} excluded invalid rows; ${duplicateRows} duplicate rows retained; ${unmatchedRows} unmatched lookup rows.` },
    ...segments.slice(0, 40).map((segment, i) => ({ id: `S${i + 1}`, label: `${segment.dimension}: ${segment.value}`, detail: `${baseline}=${formatNumber(segment.before)}, ${comparison}=${formatNumber(segment.after)}, delta=${formatNumber(segment.delta)}; rows ${segment.beforeRows} → ${segment.afterRows}.` })),
  ]
  if (adjustment) evidence.push({ id: 'F1', label: 'Conversion reconciliation', detail: `Using user-selected reference formula ${adjustment.formula}, baseline=${formatNumber(adjustment.before)}, comparison=${formatNumber(adjustment.after)}, delta=${formatNumber(adjustment.delta)}, change=${adjustment.change === null ? 'undefined' : rounded(adjustment.change)}%; ${mismatches} rows differ from reported metric. Reported delta minus reference delta=${formatNumber(adjustment.discrepancy)}. Reference rates are supplied data, not independently verified.` })
  return { metric: mapping.metric, baseline, comparison, before, after, delta: after - before, change: change(before, after), beforeRows, afterRows, totalRows: table.rows.length, excludedRows, duplicateRows, unmatchedRows: unmatchedRows || 0, trend: [...trend].sort(([a], [b]) => a.localeCompare(b)).map(([period, v]) => ({ period, ...v })), segments, adjustment, evidence, warnings }
}
