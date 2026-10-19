'use client'

import { useRef, useState } from 'react'
import { ArrowDownToLine, FileUp, LoaderCircle } from 'lucide-react'
import { parseCsv, type Table } from '@/lib/detective/engine'
import { importData, templateCSV, UPLOAD_LIMITS, type Currency, type UploadInput } from '@/lib/pipeline/upload'

export function PipelineUpload({ onLoad, active }: { onLoad: (input: UploadInput) => void; active: boolean }) {
  const [file, setFile] = useState<UploadInput['file'] | null>(null)
  const [table, setTable] = useState<Table | null>(null)
  const [mapping, setMapping] = useState<UploadInput['mapping']>({ eventId: '', amount: '' })
  const [currency, setCurrency] = useState<Currency>('INR')
  const [units, setUnits] = useState<UploadInput['units']>('major')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const version = useRef(0)

  async function read(selected?: File) {
    const current = ++version.current
    setError(''); setFile(null); setTable(null); setLoaded(false); setBusy(false)
    if (!selected) return
    setBusy(true)
    try {
      if (selected.name.length > 200) throw new Error('Use a filename below 200 characters.')
      if (selected.size > UPLOAD_LIMITS.bytes) throw new Error('Choose a CSV below 1 MB.')
      const source = { name: selected.name, text: await selected.text() }
      if (version.current !== current) return
      const parsed = parseCsv(source)
      if (parsed.rows.length > UPLOAD_LIMITS.rows) throw new Error('Choose a CSV with at most 5,000 data rows.')
      const find = (aliases: string[]) => parsed.columns.find(column => aliases.includes(column.toLowerCase().replace(/[ -]/g, '_'))) || ''
      setMapping({ eventId: find(['transaction_id', 'event_id', 'id', 'transactionid', 'invoice_no', 'invoiceno']), amount: find(['amount', 'amount_paise', 'amount_cents', 'total', 'revenue', 'sales']), orderId: find(['order_id', 'orderid']), kind: find(['type', 'kind', 'transaction_type']), currency: find(['currency', 'currency_code']) })
      setFile(source); setTable(parsed)
      if (find(['amount_paise', 'amount_cents'])) setUnits('minor'); else setUnits('major')
    } catch (failure) { if (version.current === current) setError(failure instanceof Error ? failure.message : 'The CSV could not be read.') }
    finally { if (version.current === current) setBusy(false) }
  }
  function template() {
    const url = URL.createObjectURL(new Blob([templateCSV], { type: 'text/csv;charset=utf-8' }))
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'pipeline-transaction-template.csv'; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  function load() {
    if (!file) return
    setError('')
    try { const input: UploadInput = { file, mapping: { eventId: mapping.eventId, amount: mapping.amount, ...(mapping.orderId ? { orderId: mapping.orderId } : {}), ...(mapping.kind ? { kind: mapping.kind } : {}), ...(mapping.currency ? { currency: mapping.currency } : {}) }, currency, units }; importData(input); onLoad(input); setLoaded(true) }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Check the selected columns.') }
  }
  return <section className="pipeline-panel mt-7 p-5 md:p-7" aria-labelledby="upload-title">
    <div className="flex flex-wrap items-start justify-between gap-4"><div><p className="pipeline-label">Your records / Your results</p><h2 id="upload-title" className="mt-2 text-2xl font-medium tracking-tight">Process your own data.</h2><p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted-foreground">Upload a transaction or sales CSV, map its columns, and build a deduplicated revenue ledger from the actual rows. Invalid records stay visible in quarantine.</p></div><button className="pipeline-button" onClick={template}><ArrowDownToLine className="size-4" aria-hidden /> Download CSV template</button></div>
    <label className="mt-5 flex cursor-pointer flex-wrap items-center gap-3 rounded-md border border-dashed border-lime/40 bg-background/60 p-5 text-sm hover:border-lime"><FileUp className="size-5 text-lime" aria-hidden /><span className="font-medium">Choose CSV or TSV</span><span className="text-xs text-muted-foreground">Up to 1 MB · 5,000 rows · 40 columns</span><input className="w-full text-xs text-muted-foreground file:mr-3 file:rounded file:border-0 file:bg-secondary file:px-3 file:py-2 file:text-foreground md:w-auto" type="file" accept=".csv,.tsv,text/csv,text/tab-separated-values" aria-label="Upload transaction CSV" onChange={event => void read(event.target.files?.[0])} /></label>
    {busy && <p role="status" className="mt-3 flex items-center gap-2 text-sm"><LoaderCircle className="size-4 animate-spin" aria-hidden />Reading your file…</p>}
    {table && <div className="mt-5"><p className="text-xs text-lime">{file?.name} · {table.rows.length.toLocaleString('en-IN')} data rows · {table.columns.length} columns</p><div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {([{ key: 'eventId', label: 'Transaction ID', required: true }, { key: 'amount', label: 'Amount', required: true }, { key: 'orderId', label: 'Order ID', required: false }, { key: 'kind', label: 'Type (payment / refund)', required: false }, { key: 'currency', label: 'Currency column', required: false }] as const).map(field => <label key={field.key} className="grid gap-2 text-xs text-muted-foreground">{field.label}{field.required ? ' *' : ' (optional)'}<select value={mapping[field.key] || ''} onChange={event => { setLoaded(false); setMapping(previous => ({ ...previous, [field.key]: event.target.value || undefined })) }} className="min-w-0 rounded border border-border bg-background px-3 py-2.5 text-sm text-foreground"><option value="">{field.required ? 'Choose column' : field.key === 'kind' ? 'Infer from amount sign' : field.key === 'orderId' ? 'Use transaction ID' : 'Use chosen currency'}</option>{table.columns.map(column => <option key={column} value={column}>{column}</option>)}</select></label>)}
      <label className="grid gap-2 text-xs text-muted-foreground">Dataset currency<select value={currency} onChange={event => { setLoaded(false); setCurrency(event.target.value as Currency) }} className="rounded border border-border bg-background px-3 py-2.5 text-sm text-foreground">{(['INR', 'USD', 'EUR', 'GBP'] as const).map(value => <option key={value} value={value}>{value}</option>)}</select></label>
      <label className="grid gap-2 text-xs text-muted-foreground">Amount units<select value={units} onChange={event => { setLoaded(false); setUnits(event.target.value as UploadInput['units']) }} className="rounded border border-border bg-background px-3 py-2.5 text-sm text-foreground"><option value="major">Rupees / dollars / euros / pounds (1499.50)</option><option value="minor">Paise / cents / pence (149950)</option></select></label>
    </div><details className="mt-5 text-xs"><summary className="cursor-pointer text-muted-foreground">Preview first 5 source rows</summary><div className="mt-3 overflow-auto"><table className="pipeline-table"><thead><tr>{table.columns.map(column => <th key={column}>{column}</th>)}</tr></thead><tbody>{table.rows.slice(0, 5).map((row, i) => <tr key={i}>{table.columns.map(column => <td key={column}>{row[column]}</td>)}</tr>)}</tbody></table></div></details><div className="mt-5 flex flex-wrap items-center gap-4"><button className="pipeline-button pipeline-primary" disabled={!mapping.eventId || !mapping.amount} onClick={load}>Load my dataset</button>{loaded && active && <p role="status" className="text-xs text-lime">Dataset loaded. Use “Process all rows” below to build the ledger.</p>}</div></div>}
    {error && <p role="alert" className="mt-4 text-sm text-amber-300">{error}</p>}
    <p className="mt-5 text-xs leading-relaxed text-muted-foreground">File processing stays in this tab. Nothing is uploaded when you load or process a CSV. Clicking “Explain this run” sends the CSV and mappings to this site's server for independent calculation; Gemini receives aggregate evidence and processing incidents, without raw records, filenames or transaction IDs. Avoid sensitive customer information.</p>
    <details className="mt-6 border-t border-border pt-5" open><summary className="cursor-pointer text-sm font-medium text-lime">How to use this with your data</summary><ol className="mt-4 list-decimal space-y-3 pl-5 text-sm leading-relaxed text-muted-foreground"><li><strong className="font-medium text-foreground">Prepare a CSV.</strong> Include a transaction ID and an amount column. Use an event-level ID; a payment and its refund need different IDs. Other columns may stay in the file.</li><li><strong className="font-medium text-foreground">Map the fields.</strong> Choose the ID and amount columns, currency, and whether values are major or minor units. Optional type values are payment or refund. Without a type column, negative amounts are refunds. Refunds are subtracted even if their source amount is positive.</li><li><strong className="font-medium text-foreground">Load and process.</strong> Click “Load my dataset”, then “Process all rows”. For a step-by-step view, use “Process next 100 rows” or “Auto process”. Compare valid source revenue with warehouse revenue. Repeated IDs with identical values are counted once; conflicting IDs and malformed rows are quarantined.</li><li><strong className="font-medium text-foreground">Inspect and correct.</strong> Open Quarantine, inspect the source row and reason, correct the original CSV, then reload it. Approving v2 fixes an injected field rename; it does not repair invalid amounts or conflicting IDs.</li><li><strong className="font-medium text-foreground">Test recovery.</strong> Before processing all rows, inject a consumer crash or schema fault. Recover the consumer, approve the injected v2 mapping when needed, then replay. Faults affect an in-memory copy; your file is unchanged.</li><li><strong className="font-medium text-foreground">Export the result.</strong> Download the clean ledger as CSV, quarantined rows as CSV, or the complete reproducible run as JSON. Gemini explanations are optional.</li></ol><p className="mt-4 text-xs leading-relaxed text-muted-foreground">Amounts must be plain numbers without symbols or thousands separators, with at most two decimal places in major units. Keep each dataset in one currency; no exchange-rate conversion is performed. Invalid rows are excluded from known revenue totals, so a zero revenue gap alone does not mean the entire file is reconciled.</p></details>
  </section>
}
