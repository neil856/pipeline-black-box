import { importData, type UploadInput, type Currency } from './upload'
/** Deterministic, bounded event-processing lab. No external broker is claimed. */
export const actionNames = ['seed', 'burst', 'duplicate', 'drift', 'crash', 'recover', 'migrate', 'replay', 'process-all'] as const
export type Action = typeof actionNames[number]
export type Delivery = {
  offset: number
  eventId: string
  orderId: string
  version: 1 | 2
  kind: 'payment' | 'refund'
  payload: Record<string, string | number>
  status: 'pending' | 'applied' | 'duplicate' | 'quarantined'
  attempts: number
  issues?: string[]
  raw?: Record<string, string>
}
export type LedgerRow = { eventId: string; orderId: string; amount: number; kind: 'payment' | 'refund' }
export type Incident = { step: number; level: 'info' | 'warning' | 'error'; message: string }
export type Snapshot = { step: number; expected: number; actual: number }
export type PipelineState = {
  mode: 'sample' | 'upload'; currency: Currency; filename?: string; inputRows: number
  actions: Action[]; log: Delivery[]; ledger: LedgerRow[]; quarantine: number[]
  checkpoint: number; online: boolean; acceptV2: boolean; nextId: number
  skipped: number; reprocessed: number; incidents: Incident[]; history: Snapshot[]
}

export function emptyState(): PipelineState {
  return { mode: 'sample', currency: 'INR', inputRows: 0, actions: [], log: [], ledger: [], quarantine: [], checkpoint: 0, online: true, acceptV2: false, nextId: 1, skipped: 0, reprocessed: 0, incidents: [], history: [{ step: 0, expected: 0, actual: 0 }] }
}

function sourceAmount(event: Delivery): number {
  if (event.issues?.length) return 0
  return Number(event.version === 1 ? event.payload.amountPaise : event.payload.valuePaise)
}

export function metrics(state: PipelineState) {
  const unique = new Map(state.log.filter(event => !event.issues?.length).map(event => [event.eventId, event]))
  const expected = [...unique.values()].reduce((total, event) => total + sourceAmount(event), 0)
  const actual = state.ledger.reduce((total, row) => total + row.amount, 0)
  return {
    expected, actual, gap: expected - actual, sourceEvents: unique.size,
    deliveries: state.log.length, applied: state.ledger.length, skipped: state.skipped,
    quarantined: state.quarantine.length, backlog: state.log.length - state.checkpoint,
    invalidRows: state.log.filter(event => event.issues?.length).length,
    reconciled: expected === actual && state.quarantine.length === 0 && state.checkpoint === state.log.length,
  }
}

function record(state: PipelineState, level: Incident['level'], message: string) {
  state.incidents.push({ step: state.actions.length, level, message })
}

function append(state: PipelineState, count: number, version: 1 | 2) {
  for (let i = 0; i < count; i++) {
    const id = state.nextId++
    const kind = id % 7 === 0 ? 'refund' : 'payment'
    const amount = (kind === 'refund' ? -1 : 1) * [49900, 129900, 24900, 79900, 199900][(id - 1) % 5]
    state.log.push({
      offset: state.log.length, eventId: `evt-${String(id).padStart(4, '0')}`,
      orderId: `ORD-${String(kind === 'refund' ? id - 1 : id).padStart(4, '0')}`,
      version, kind, payload: version === 1 ? { amountPaise: amount, currency: 'INR' } : { valuePaise: amount, currency: 'INR' },
      status: 'pending', attempts: 0,
    })
  }
}

function processEvent(state: PipelineState, event: Delivery, seen = new Set(state.ledger.map(row => row.eventId))) {
  event.attempts++
  if (event.issues?.length) {
    event.status = 'quarantined'
    if (!state.quarantine.includes(event.offset)) state.quarantine.push(event.offset)
    return
  }
  if (seen.has(event.eventId)) {
    event.status = 'duplicate'
    state.skipped++
    return
  }
  if (event.version === 2 && !state.acceptV2) {
    event.status = 'quarantined'
    if (!state.quarantine.includes(event.offset)) state.quarantine.push(event.offset)
    return
  }
  const amount = sourceAmount(event)
  if (!Number.isSafeInteger(amount) || event.payload.currency !== state.currency) throw new Error('Invalid generated source event.')
  state.ledger.push({ eventId: event.eventId, orderId: event.orderId, amount, kind: event.kind })
  seen.add(event.eventId)
  event.status = 'applied'
  state.quarantine = state.quarantine.filter(offset => offset !== event.offset)
}

function consume(state: PipelineState, crashAfterWrite = false, batchSize = Infinity) {
  if (!state.online) return
  const seen = new Set(state.ledger.map(row => row.eventId))
  let processed = 0
  while (state.checkpoint < state.log.length && processed++ < batchSize) {
    const event = state.log[state.checkpoint]
    processEvent(state, event, seen)
    if (crashAfterWrite && (event.status === 'applied' || event.status === 'duplicate')) {
      state.online = false
      record(state, 'error', `Consumer stopped after writing ${event.eventId}, before acknowledging offset ${event.offset}. Recovery will redeliver this event.`)
      return
    }
    state.checkpoint++
  }
}

export function transition(previous: PipelineState, action: Action): PipelineState {
  if (previous.actions.length >= 100) throw new Error('This run reached 100 actions. Reset to start another run.')
  if (!actionNames.includes(action)) throw new Error('Unknown pipeline action.')
  const state: PipelineState = JSON.parse(JSON.stringify(previous))
  state.actions.push(action)
  switch (action) {
    case 'seed':
      if (state.mode === 'upload') throw new Error('Synthetic events cannot be mixed into uploaded data.')
      append(state, 12, 1)
      record(state, 'info', 'Twelve synthetic payment/refund events appended to the immutable source log.')
      consume(state)
      break
    case 'burst':
      if (state.mode === 'upload') { consume(state, false, 100); record(state, 'info', 'Processed up to 100 uploaded rows from the current checkpoint. Invalid rows were quarantined.'); break }
      append(state, 6, 1)
      record(state, 'info', 'Six source events appended. The consumer processes them only when it is online.')
      consume(state)
      break
    case 'duplicate': {
      const seen = new Set<string>()
      const originals = state.log.filter(event => !event.issues?.length && !seen.has(event.eventId) && seen.add(event.eventId)).slice(0, 4)
      if (!originals.length) { record(state, 'warning', 'No source events to duplicate. Add a batch first.'); break }
      for (const event of originals) state.log.push({ ...event, payload: { ...event.payload }, offset: state.log.length, status: 'pending', attempts: 0 })
      record(state, 'warning', `${originals.length} duplicate deliveries injected; event IDs are preserved.`)
      consume(state)
      break
    }
    case 'drift':
      if (state.mode === 'upload') {
        const pending = state.log.slice(state.checkpoint).filter(event => !event.issues?.length && event.version === 1).slice(0, 3)
        for (const event of pending) { event.version = 2; event.payload = { valuePaise: event.payload.amountPaise, currency: state.currency } }
        record(state, 'warning', `Fault injection renamed the normalized amount field in ${pending.length} pending rows. The original uploaded payload is unchanged.`)
        consume(state, false, 100)
        break
      }
      append(state, 3, 2)
      record(state, 'warning', 'Three v2 events use valuePaise instead of amountPaise. The v1 contract quarantines them until the mapping is approved.')
      consume(state)
      break
    case 'crash':
      if (!state.online) { record(state, 'warning', 'Consumer is already stopped. Recover it to process the backlog.'); break }
      if (state.mode === 'upload' && state.checkpoint === state.log.length) { record(state, 'warning', 'No pending uploaded rows. Reset this dataset to test a crash before processing.'); break }
      if (state.mode === 'sample') append(state, 4, 1)
      consume(state, true)
      break
    case 'recover':
      state.online = true
      consume(state)
      record(state, 'info', 'Consumer resumed from its last acknowledged offset. Already-written event IDs were skipped safely.')
      break
    case 'migrate':
      state.acceptV2 = true
      if (state.online) {
        const offsets = [...state.quarantine]
        for (const offset of offsets) { processEvent(state, state.log[offset]); state.reprocessed++ }
        consume(state)
        record(state, 'info', `v2 contract approved: valuePaise → amountPaise. Reprocessed ${offsets.length} quarantined deliveries.`)
      } else record(state, 'warning', 'v2 contract approved. Recover the consumer, then replay to reprocess quarantined events.')
      break
    case 'process-all':
      consume(state)
      record(state, 'info', 'Processed all remaining source rows through validation and deduplication. Rejected rows remain in quarantine.')
      break
    case 'replay':
      if (!state.online) { record(state, 'warning', 'Recover the consumer before replaying the log.'); break }
      state.checkpoint = 0
      consume(state)
      record(state, 'info', 'Source log replayed from offset zero. The ledger retained one row per event ID.')
      break
  }
  const { expected, actual } = metrics(state)
  state.history.push({ step: state.actions.length, expected, actual })
  return state
}

export function run(actions: readonly Action[], upload?: UploadInput) {
  const initial = emptyState()
  if (upload) {
    const data = importData(upload)
    initial.mode = 'upload'; initial.currency = data.currency; initial.filename = data.filename; initial.inputRows = data.rows.length
    initial.log = data.rows.map((row, offset) => ({ offset, eventId: row.eventId, orderId: row.orderId, version: 1, kind: row.kind, payload: { amountPaise: row.amount ?? 0, currency: data.currency }, status: 'pending', attempts: 0, issues: row.issues, raw: row.raw }))
    record(initial, 'info', `Imported ${data.rows.length} rows. No rows have been silently dropped. Process a batch to validate, quarantine and write the ledger.`)
    initial.history = [{ step: 0, expected: metrics(initial).expected, actual: 0 }]
  }
  return actions.reduce(transition, initial)
}

export function evidence(state: PipelineState) {
  const m = metrics(state)
  return [
    { id: 'E1', fact: `${m.sourceEvents} unique source events across ${m.deliveries} deliveries; monetary values use integer ${state.currency} minor units (100 = 1 major unit). ${m.invalidRows} invalid deliveries are excluded from known revenue totals; these totals do not represent the entire file while invalid rows remain.` },
    { id: 'E2', fact: `Source net revenue ${m.expected} ${state.currency} minor units; warehouse net revenue ${m.actual} ${state.currency} minor units; gap ${m.gap} ${state.currency} minor units.` },
    { id: 'E3', fact: `${m.applied} warehouse rows, ${m.skipped} duplicate/replay processing attempts skipped, ${m.quarantined} quarantined deliveries.` },
    { id: 'E4', fact: `Consumer ${state.online ? 'online' : 'stopped'}, next unacknowledged offset ${state.checkpoint}, ${m.backlog} unacknowledged deliveries.` },
    { id: 'E5', fact: `Accepted contract: ${state.acceptV2 ? 'v1 and v2 with an explicitly approved field mapping' : 'v1 only'}.` },
    { id: 'E6', fact: `Reconciliation ${m.reconciled ? 'passes' : 'is incomplete'}. Data mode: ${state.mode === 'upload' ? 'user-uploaded CSV; computed from actual supplied rows' : 'synthetic example'}. Processing is in-browser, not a live Kafka or Debezium deployment.` },
  ]
}
