'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Activity, ArrowDownToLine, ArrowRight, Check, ChevronRight, CircleAlert, Copy, Database, FileJson, GitBranch, LoaderCircle, Pause, Play, RotateCcw, ShieldCheck, Sparkles, Unplug, Workflow, Wrench } from 'lucide-react'
import { evidence, metrics, run, type Action, type PipelineState } from '@/lib/pipeline/engine'
import { PipelineUpload } from './pipeline-upload'
import { csvText, type UploadInput } from '@/lib/pipeline/upload'
import type { IncidentReport } from '@/lib/pipeline/narrative'

const formatMoney = (paise: number, currency: string) => new Intl.NumberFormat('en-IN', { style: 'currency', currency, maximumFractionDigits: 2 }).format(paise / 100)
const faults = [
  { action: 'duplicate' as const, title: 'Duplicate deliveries', detail: 'Redeliver 4 events with the same IDs.', icon: Copy },
  { action: 'drift' as const, title: 'Break the schema', detail: 'Rename the amount field in 3 new events.', icon: GitBranch },
  { action: 'crash' as const, title: 'Crash the consumer', detail: 'Stop after a write, before acknowledgement.', icon: Unplug },
]

function ReconciliationChart({ state }: { state: PipelineState }) {
  const money = (value: number) => formatMoney(value, state.currency)
  const history = state.history
  const values = history.flatMap(point => [point.expected, point.actual])
  const low = Math.min(0, ...values), high = Math.max(100, ...values), range = high - low
  const points = (key: 'expected' | 'actual') => history.map((point, i) => `${20 + i / Math.max(1, history.length - 1) * 660},${135 - (point[key] - low) / range * 115}`).join(' ')
  return <div>
    <svg viewBox="0 0 700 160" className="mt-3 w-full" role="img" aria-label="Net revenue reconciliation across actions. Source revenue and warehouse revenue should converge after recovery.">
      {[20, 58, 96, 135].map(y => <line key={y} x1="20" x2="680" y1={y} y2={y} stroke="var(--border)" />)}
      <polyline points={points('expected')} fill="none" stroke="var(--lime)" strokeWidth="2.5" />
      <polyline points={points('actual')} fill="none" stroke="var(--violet)" strokeWidth="2.5" strokeDasharray="6 4" />
      <text x="20" y="157" fontSize="10" fill="var(--muted-foreground)">Start</text>
      <text x="680" y="157" textAnchor="end" fontSize="10" fill="var(--muted-foreground)">Action {state.actions.length}</text>
    </svg>
    <div className="mt-2 flex flex-wrap gap-x-6 gap-y-2 text-xs text-muted-foreground"><span><span className="mr-2 inline-block h-0.5 w-5 bg-lime align-middle" />Source: {money(metrics(state).expected)}</span><span><span className="mr-2 inline-block h-0.5 w-5 bg-violet align-middle" />Warehouse: {money(metrics(state).actual)}</span></div>
  </div>
}

export function PipelineWorkspace() {
  const [upload, setUpload] = useState<UploadInput | undefined>(undefined)
  const [actions, setActions] = useState<Action[]>(['seed'])
  const [streaming, setStreaming] = useState(false)
  const [tab, setTab] = useState<'events' | 'warehouse' | 'quarantine'>('events')
  const [selected, setSelected] = useState<number | null>(null)
  const [report, setReport] = useState<IncidentReport | null>(null)
  const [reportModel, setReportModel] = useState('')
  const [aiError, setAiError] = useState('')
  const [loading, setLoading] = useState(false)
  const [configured, setConfigured] = useState<boolean | null>(null)
  const requestRef = useRef<AbortController | null>(null)
  const state = useMemo(() => run(actions, upload), [actions, upload])
  const money = (value: number) => formatMoney(value, state.currency)
  const m = metrics(state)
  const limit = actions.length >= 96

  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/pipeline/config', { signal: controller.signal }).then(res => res.json()).then(data => setConfigured(Boolean(data.configured))).catch(() => { if (!controller.signal.aborted) setConfigured(false) })
    return () => controller.abort()
  }, [])
  useEffect(() => {
    requestRef.current?.abort()
    setReport(null); setAiError(''); setLoading(false)
  }, [actions, upload])
  useEffect(() => () => requestRef.current?.abort(), [])
  useEffect(() => {
    if (!streaming || limit || (upload && (m.backlog === 0 || !state.online))) return
    const timer = setInterval(() => setActions(previous => previous.length < 96 ? [...previous, 'burst'] : previous), 1800)
    return () => clearInterval(timer)
  }, [streaming, limit, upload, m.backlog, state.online])

  function act(...next: Action[]) {
    setStreaming(false)
    setSelected(null)
    setActions(previous => previous.length + next.length <= 100 ? [...previous, ...next] : previous)
  }
  function reset() { setStreaming(false); setSelected(null); setActions(upload ? [] : ['seed']) }
  function download() {
    const data = { project: 'Pipeline Black Box', engineVersion: 2, mode: upload ? 'uploaded transactions' : 'synthetic example', upload, actions, metrics: m, evidence: evidence(state), events: state.log, warehouse: state.ledger, incidents: state.incidents }
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'pipeline-black-box-run.json'; anchor.click(); URL.revokeObjectURL(url)
  }
  async function explain() {
    setStreaming(false)
    requestRef.current?.abort()
    const controller = new AbortController(); requestRef.current = controller
    setLoading(true); setAiError(''); setReport(null)
    try {
      const response = await fetch('/api/pipeline', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ actions, upload }), signal: controller.signal })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'The report could not be generated.')
      if (!controller.signal.aborted) { setReport(data.report); setReportModel(data.model || ''); setAiError(data.aiError || '') }
    } catch (error) { if (!controller.signal.aborted) setAiError(error instanceof Error ? error.message : 'Could not reach the report service.') }
    finally { if (!controller.signal.aborted) setLoading(false) }
  }
  function saveCSV(filename: string, text: string) {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }))
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = filename; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  function exportLedger() {
    saveCSV('pipeline-clean-ledger.csv', csvText(['transaction_id', 'order_id', 'amount', 'type', 'currency'], state.ledger.map(row => [row.eventId, row.orderId, row.amount / 100, row.kind, state.currency])))
  }
  function exportQuarantine() {
    const rows = state.log.filter(event => state.quarantine.includes(event.offset))
    const columns = [...new Set(rows.flatMap(row => Object.keys(row.raw || {})))]
    saveCSV('pipeline-quarantined-rows.csv', csvText(['delivery_offset', 'transaction_id', 'reason', ...columns.map(c => 'source.' + c)], rows.map(row => [row.offset, row.eventId, row.issues?.join(' ') || 'Unapproved v2 schema mapping.', ...columns.map(c => row.raw?.[c] || '')])))
  }
  const shownEvents = (tab === 'quarantine' ? state.log.filter(event => state.quarantine.includes(event.offset)) : state.log).slice(-30).reverse()
  const selectedEvent = selected === null ? null : state.log[selected]

  return <div>
    <div className="mt-9 flex flex-wrap items-center justify-between gap-4">
      <p className="flex items-center gap-2 font-mono text-xs uppercase tracking-[.18em] text-lime"><Workflow className="size-4" aria-hidden /> Reliability lab / 01</p>
      <span className="rounded-full border border-border bg-card px-3 py-1.5 font-mono text-[10px] uppercase tracking-widest text-muted-foreground">{upload ? 'Your CSV · Local processing' : 'Example data · Browser replay'}</span>
    </div>
    <div className="mt-5 flex flex-wrap items-end justify-between gap-6">
      <div><h1 className="text-4xl font-medium leading-tight tracking-tight md:text-6xl">Pipeline <span className="font-serif italic text-lime">Black Box.</span></h1><p className="mt-4 max-w-2xl leading-relaxed text-muted-foreground">Break the pipeline. Follow the evidence. Process real transactions, trace failures, and bring the ledger back into balance.</p></div>
      <div className="flex flex-col items-start gap-4 md:items-end"><p className="font-mono text-[10px] uppercase tracking-[.12em] text-muted-foreground">Built by Palash Verma</p><button className="pipeline-button" onClick={download}><ArrowDownToLine className="size-4" aria-hidden /> Export run</button></div>
    </div>

    <PipelineUpload active={Boolean(upload)} onLoad={input => { setStreaming(false); setSelected(null); setTab('events'); setUpload(input); setActions([]) }} />
    {upload && <div className="mt-5 rounded-lg border border-lime/30 bg-lime/5 p-5"><p className="text-sm font-medium text-lime">Processing your file: {upload.file.name}</p><p className="mt-2 text-xs leading-relaxed text-muted-foreground">{state.inputRows.toLocaleString('en-IN')} original rows · {m.invalidRows} invalid rows flagged · {state.currency}. {m.invalidRows > 0 ? 'Invalid rows are excluded from known revenue totals; the full file total remains unresolved until they are corrected.' : 'All rows passed source validation.'} No synthetic records are added. Use the processing controls below; reset keeps your dataset.</p><button className="pipeline-button pipeline-primary mt-4" disabled={limit || !state.online || m.backlog === 0} onClick={() => act('process-all')}>Process all rows</button></div>}
    <div className="mt-8 flex flex-wrap items-center justify-between gap-4 rounded-lg border border-lime/20 bg-lime/5 p-4 md:px-6">
      <p className="max-w-2xl text-sm leading-relaxed"><span className="font-medium text-lime">Try the example, or use your CSV.</span> Inject duplicates, break the schema, crash the consumer, then recover and reconcile the ledger.</p>
      <button className="pipeline-button pipeline-primary" onClick={() => { setStreaming(false); setSelected(null); setUpload(undefined); setActions(['seed', 'duplicate', 'drift', 'crash', 'burst']) }}><Play className="size-3.5" aria-hidden /> Load incident scenario</button>
    </div>

    <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
      {[
        { label: 'Valid source net revenue', value: money(m.expected), detail: `${m.sourceEvents} valid unique events · payments − refunds`, tone: '' },
        { label: 'Clean warehouse revenue', value: money(m.actual), detail: `${m.applied} unique ledger rows`, tone: '' },
        { label: 'Revenue gap', value: money(m.gap), detail: m.reconciled ? 'Balanced · all deliveries acknowledged' : 'Source minus warehouse', tone: m.gap === 0 ? 'text-lime' : 'text-amber-300' },
        { label: 'Consumer backlog', value: String(m.backlog).padStart(2, '0'), detail: `${m.quarantined} quarantined · ${m.skipped} attempts skipped`, tone: !state.online ? 'text-red-300' : '' },
      ].map(item => <div key={item.label} className="pipeline-panel p-4 md:p-5"><p className="pipeline-label">{item.label}</p><p className={`mt-4 break-all text-xl font-medium tracking-tight sm:text-2xl ${item.tone}`}>{item.value}</p><p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">{item.detail}</p></div>)}
    </div>

    <div className="mt-5 grid gap-5 lg:grid-cols-[280px_minmax(0,1fr)]">
      <aside className="pipeline-panel p-5">
        <p className="pipeline-label">Control room</p>
        <h2 className="mt-2 text-xl font-medium">Process & test.</h2>
        <div className="mt-5 grid gap-2">
          {faults.map(({ action, title, detail, icon: Icon }) => <button key={action} disabled={limit || (action === 'crash' && !state.online) || (Boolean(upload) && (action === 'crash' || action === 'drift') && m.backlog === 0)} className="group rounded-md border border-border p-3.5 text-left transition-colors hover:border-amber-300/50 hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-40" onClick={() => act(action)}><span className="flex items-center gap-2 text-sm"><Icon className="size-4 text-amber-300" aria-hidden />{title}</span><span className="mt-2 block text-xs leading-relaxed text-muted-foreground">{upload && action === 'drift' ? 'Rename the normalized amount field in up to 3 pending rows.' : upload && action === 'crash' ? 'Stop while processing a pending uploaded row.' : detail}</span></button>)}
        </div>
        <div className="mt-6 border-t border-border pt-5"><p className="pipeline-label">Recovery actions</p><div className="mt-3 grid gap-2">
          <button className="pipeline-button justify-start" disabled={actions.length >= 100 || state.online} onClick={() => act('recover')}><Activity className="size-4 text-lime" aria-hidden /> Recover consumer</button>
          <button className="pipeline-button justify-start" disabled={actions.length >= 100 || state.acceptV2} onClick={() => act('migrate')}><Wrench className="size-4 text-lime" aria-hidden /> Approve v2 & reprocess</button>
          <button className="pipeline-button justify-start" disabled={actions.length >= 100 || !state.online} onClick={() => act('replay')}><RotateCcw className="size-4 text-lime" aria-hidden /> Replay from offset 0</button>
        </div></div>
        <p className="mt-5 text-xs leading-relaxed text-muted-foreground">Recovery uses event IDs to prevent repeated writes. Schema changes need your explicit approval.</p>
      </aside>

      <div className="min-w-0 space-y-5">
        <section className="pipeline-panel overflow-hidden" aria-labelledby="topology-title">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4"><h2 id="topology-title" className="pipeline-label">Event processing topology</h2><span className={`flex items-center gap-2 text-xs ${state.online ? 'text-lime' : 'text-red-300'}`}><span className={`size-1.5 rounded-full ${state.online ? 'bg-lime' : 'bg-red-300'}`} />Consumer {state.online ? 'online' : 'stopped'}</span></div>
          <div className="pipeline-grid grid grid-cols-2 gap-3 p-5 md:grid-cols-4">
            {[
              { label: '01 / Source', title: 'Commerce events', value: `${m.sourceEvents} unique`, icon: FileJson },
              { label: '02 / Log', title: 'Append-only log', value: `${m.deliveries} deliveries`, icon: GitBranch },
              { label: '03 / Consumer', title: state.online ? 'Validate & dedupe' : 'Awaiting recovery', value: `Checkpoint ${state.checkpoint}`, icon: Workflow },
              { label: '04 / Warehouse', title: 'Revenue ledger', value: `${m.applied} committed`, icon: Database },
            ].map(({ label, title, value, icon: Icon }, i) => <div key={label} className={`relative rounded-md border bg-background/80 p-4 ${i === 2 && !state.online ? 'border-red-300/50' : 'border-border'}`}><p className="pipeline-label">{label}</p><Icon className={`my-5 size-6 ${i === 2 && !state.online ? 'text-red-300' : 'text-lime'}`} aria-hidden /><p className="text-xs font-medium">{title}</p><p className="mt-2 font-mono text-[10px] text-muted-foreground">{value}</p></div>)}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-5 py-3 text-xs"><span className="flex items-center gap-2 text-muted-foreground"><ShieldCheck className="size-4 text-lime" aria-hidden /> Accepted contracts: {state.acceptV2 ? 'v1 + v2' : 'v1'}</span><button className="flex items-center gap-2 text-amber-300 hover:underline" onClick={() => setTab('quarantine')}>{m.quarantined} in quarantine <ChevronRight className="size-3" aria-hidden /></button></div>
        </section>
        <section className="pipeline-panel p-5" aria-labelledby="reconciliation-title"><div className="flex flex-wrap items-center justify-between gap-2"><h2 id="reconciliation-title" className="pipeline-label">Revenue reconciliation / {state.currency}</h2><span className={`flex items-center gap-1.5 text-xs ${m.reconciled ? 'text-lime' : 'text-amber-300'}`}>{m.reconciled ? <Check className="size-3.5" aria-hidden /> : <CircleAlert className="size-3.5" aria-hidden />}{m.reconciled ? 'Reconciled' : 'Needs attention'}</span></div><ReconciliationChart state={state} /></section>
      </div>
    </div>

    <section className="pipeline-panel mt-5 overflow-hidden" aria-labelledby="ledger-title">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border px-5 py-4"><div role="tablist" aria-label="Pipeline records" className="flex flex-wrap gap-4">{([{ id: 'events', label: `Event log (${m.deliveries})` }, { id: 'warehouse', label: `Warehouse (${m.applied})` }, { id: 'quarantine', label: `Quarantine (${m.quarantined})` }] as const).map(item => <button id={`tab-${item.id}`} role="tab" aria-selected={tab === item.id} aria-controls={`panel-${item.id}`} key={item.id} className={`border-b pb-1 text-xs ${tab === item.id ? 'border-lime text-lime' : 'border-transparent text-muted-foreground hover:text-foreground'}`} onClick={() => { setTab(item.id); setSelected(null) }}>{item.label}</button>)}</div><div className="flex flex-wrap gap-2"><button className="pipeline-button py-2" disabled={limit || (Boolean(upload) && (m.backlog === 0 || !state.online))} onClick={() => act('burst')}>{upload ? 'Process next 100 rows' : '+ Add 6 events'}</button><button className="pipeline-button py-2" disabled={limit || (Boolean(upload) && (m.backlog === 0 || !state.online))} onClick={() => setStreaming(value => !value)}>{streaming && !limit && (!upload || m.backlog > 0) ? <Pause className="size-3.5" aria-hidden /> : <Play className="size-3.5" aria-hidden />}{streaming && !limit && (!upload || m.backlog > 0) ? 'Pause' : upload ? 'Auto process' : 'Auto replay'}</button><button className="pipeline-button py-2" onClick={reset} aria-label="Reset pipeline run"><RotateCcw className="size-3.5" aria-hidden /> Reset</button></div></div>
      <h2 id="ledger-title" className="sr-only">Inspectable processing records</h2>
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="max-h-96 overflow-auto">
        {tab === 'warehouse' ? <table className="pipeline-table"><thead><tr><th>Event ID</th><th>Order</th><th>Type</th><th>Net amount</th><th>Write policy</th></tr></thead><tbody>{state.ledger.slice(-30).reverse().map(row => <tr key={row.eventId}><td className="font-mono text-lime">{row.eventId}</td><td>{row.orderId}</td><td>{row.kind}</td><td>{money(row.amount)}</td><td className="text-muted-foreground">Unique event ID</td></tr>)}</tbody></table> : shownEvents.length ? <table className="pipeline-table"><thead><tr><th>Offset</th><th>Event ID</th><th>Contract</th><th>Status</th><th>Attempts</th><th>Payload & validation</th></tr></thead><tbody>{shownEvents.map(event => <tr key={event.offset}><td className="font-mono text-muted-foreground">{String(event.offset).padStart(4, '0')}</td><td className="font-mono">{event.eventId}</td><td>v{event.version}</td><td><span className={event.status === 'applied' ? 'text-lime' : event.status === 'quarantined' ? 'text-amber-300' : 'text-muted-foreground'}>{event.status}</span></td><td>{event.attempts}</td><td><button className="text-lime underline underline-offset-4" aria-label={`Inspect payload at offset ${event.offset}`} onClick={() => setSelected(event.offset)}>Inspect JSON</button>{event.status === 'quarantined' && <p className="mt-2 max-w-xs whitespace-normal text-[11px] leading-relaxed text-amber-300">{event.issues?.join(' ') || 'v2 contract mapping needs approval.'}</p>}</td></tr>)}</tbody></table> : <p className="p-8 text-center text-sm text-muted-foreground">Quarantine is empty. Process your CSV to inspect validation errors, or inject a schema change in pending rows.</p>}
      </div>
      {tab === 'quarantine' && state.quarantine.length > 0 && <div className="border-t border-border px-5 py-4"><p className="text-xs text-amber-300">Invalid rows need correction in the source CSV and a fresh import. v2 approval only repairs the injected field rename.</p></div>}
      {selectedEvent && <div className="border-t border-border bg-background p-5"><p className="pipeline-label">Delivery at offset {selectedEvent.offset} / raw payload</p><pre className="mt-3 overflow-auto font-mono text-xs leading-relaxed text-lime">{JSON.stringify({ source: selectedEvent.raw, normalized: { eventId: selectedEvent.eventId, orderId: selectedEvent.orderId, version: selectedEvent.version, kind: selectedEvent.kind, ...selectedEvent.payload }, issues: selectedEvent.issues?.length ? selectedEvent.issues : selectedEvent.status === 'quarantined' ? ['v2 contract has not been approved.'] : [] }, null, 2)}</pre></div>}
      <div className="flex flex-wrap gap-3 border-t border-border px-5 py-3"><button className="pipeline-button py-2" disabled={!state.ledger.length} onClick={exportLedger}>Download clean ledger CSV</button><button className="pipeline-button py-2" disabled={!state.quarantine.length} onClick={exportQuarantine}>Download quarantine CSV</button></div>
      <p className="border-t border-border px-5 py-3 text-[11px] text-muted-foreground">Showing the latest 30 records. Export the run for the complete log. Checkpoints refer to the next unacknowledged offset; a committed row may still await acknowledgement.</p>
    </section>

    <div className="mt-5 grid gap-5 lg:grid-cols-2">
      <section className="pipeline-panel p-5"><h2 className="pipeline-label">Incident timeline</h2><ol className="mt-5 max-h-80 space-y-4 overflow-auto pr-2">{state.incidents.slice(-10).reverse().map((item, index) => <li key={`${item.step}-${index}`} className="flex gap-3"><span className={`mt-1 size-1.5 shrink-0 rounded-full ${item.level === 'error' ? 'bg-red-300' : item.level === 'warning' ? 'bg-amber-300' : 'bg-lime'}`} /><div><p className="font-mono text-[10px] text-muted-foreground">ACTION {String(item.step).padStart(2, '0')}</p><p className="mt-1 text-xs leading-relaxed">{item.message}</p></div></li>)}</ol></section>
      <section className="pipeline-panel p-5" aria-labelledby="ai-title"><div className="flex flex-wrap items-center justify-between gap-3"><h2 id="ai-title" className="flex items-center gap-2 text-sm font-medium"><Sparkles className="size-4 text-lime" aria-hidden /> Gemini incident report</h2><button className="pipeline-button py-2" disabled={loading || configured !== true} onClick={explain}>{loading ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden /> : <Sparkles className="size-3.5" aria-hidden />}{loading ? 'Investigating…' : 'Explain this run'}</button></div>
        <p className="mt-3 text-xs leading-relaxed text-muted-foreground">Gemini receives server-recomputed aggregate evidence from this run. It explains the incident; the engine handles every calculation and recovery action.</p>
        {configured === false && <p className="mt-4 text-xs text-amber-300">Gemini is unavailable on this deployment. Replay, recovery, and evidence export still work.</p>}
        {aiError && <p role="alert" className="mt-4 text-sm text-amber-300">{aiError}</p>}
        {loading && <p role="status" className="mt-5 text-sm text-muted-foreground">Replaying actions on the server and preparing an evidence-linked report…</p>}
        {report ? <div className="mt-5 space-y-5"><p className="text-sm leading-relaxed">{report.summary}</p>{report.findings.map((finding, i) => <div key={i}><h3 className="text-sm font-medium text-lime">{finding.title}</h3><p className="mt-1 text-xs leading-relaxed text-muted-foreground">{finding.explanation}</p><p className="mt-2 font-mono text-[10px] text-violet">{finding.evidenceIds.join(' · ')}</p></div>)}<div><p className="pipeline-label">Suggested next actions</p><ul className="mt-2 space-y-2">{report.nextSteps.map(step => <li key={step} className="flex gap-2 text-xs leading-relaxed"><ArrowRight className="mt-0.5 size-3 shrink-0 text-lime" aria-hidden />{step}</li>)}</ul></div><p className="font-mono text-[10px] text-muted-foreground">Generated with {reportModel} · Validate against the evidence below.</p></div> : !loading && <div className="mt-6 rounded-md border border-dashed border-border p-5 text-xs leading-relaxed text-muted-foreground">Run the incident scenario, then ask Gemini to explain the revenue gap and the safest recovery order.</div>}
      </section>
    </div>
    <details className="pipeline-panel mt-5 p-5"><summary className="cursor-pointer text-sm font-medium">Computed evidence ledger <span className="ml-2 font-mono text-[10px] text-lime">E1–E6</span></summary><ul className="mt-5 space-y-3">{evidence(state).map(item => <li id={`evidence-${item.id}`} key={item.id} className="flex gap-3 text-xs leading-relaxed"><span className="font-mono text-lime">{item.id}</span><span className="text-muted-foreground">{item.fact}</span></li>)}</ul></details>
    <div className="mt-9 flex flex-wrap items-start gap-3 border-t border-border pt-6 text-xs leading-relaxed text-muted-foreground"><ShieldCheck className="mt-0.5 size-4 shrink-0 text-lime" aria-hidden /><p className="max-w-4xl">This workspace processes uploaded transaction rows with a deterministic engine in your browser. The included example uses fictional commerce data. It demonstrates at-least-once delivery, idempotent writes, explicit contracts, quarantine and replay. Kafka and Debezium are architecture references, not services running behind this page. It does not initiate payments or connect to your bank. Uploaded records stay in this tab unless you explicitly request a server-generated report.</p></div>
    <p role="status" aria-live="polite" className="sr-only">Action {actions.length}. Consumer {state.online ? 'online' : 'stopped'}. Revenue gap {money(m.gap)}. {m.quarantined} quarantined events.</p>
    {limit && <p className="mt-4 text-sm text-amber-300">Event injection is paused at the run limit. Finish recovery, export your run, then reset to continue.</p>}
  </div>
}
