/** Deterministic, bounded event-processing lab. No external broker is claimed. */
export const actionNames = ['seed', 'burst', 'duplicate', 'drift', 'crash', 'recover', 'migrate', 'replay'] as const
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
}
export type LedgerRow = { eventId: string; orderId: string; amount: number; kind: 'payment' | 'refund' }
export type Incident = { step: number; level: 'info' | 'warning' | 'error'; message: string }
export type Snapshot = { step: number; expected: number; actual: number }
export type PipelineState = {
  actions: Action[]; log: Delivery[]; ledger: LedgerRow[]; quarantine: number[]
  checkpoint: number; online: boolean; acceptV2: boolean; nextId: number
  skipped: number; reprocessed: number; incidents: Incident[]; history: Snapshot[]
}

export function emptyState(): PipelineState {
  return { actions: [], log: [], ledger: [], quarantine: [], checkpoint: 0, online: true, acceptV2: false, nextId: 1, skipped: 0, reprocessed: 0, incidents: [], history: [{ step: 0, expected: 0, actual: 0 }] }
}

function sourceAmount(event: Delivery): number {
  return Number(event.version === 1 ? event.payload.amountPaise : event.payload.valuePaise)
}

export function metrics(state: PipelineState) {
  const unique = new Map(state.log.map(event => [event.eventId, event]))
  const expected = [...unique.values()].reduce((total, event) => total + sourceAmount(event), 0)
  const actual = state.ledger.reduce((total, row) => total + row.amount, 0)
  return {
    expected, actual, gap: expected - actual, sourceEvents: unique.size,
    deliveries: state.log.length, applied: state.ledger.length, skipped: state.skipped,
    quarantined: state.quarantine.length, backlog: state.log.length - state.checkpoint,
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

function processEvent(state: PipelineState, event: Delivery) {
  event.attempts++
  if (state.ledger.some(row => row.eventId === event.eventId)) {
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
  if (!Number.isSafeInteger(amount) || event.payload.currency !== 'INR') throw new Error('Invalid generated source event.')
  state.ledger.push({ eventId: event.eventId, orderId: event.orderId, amount, kind: event.kind })
  event.status = 'applied'
  state.quarantine = state.quarantine.filter(offset => offset !== event.offset)
}

function consume(state: PipelineState, crashAfterWrite = false) {
  if (!state.online) return
  while (state.checkpoint < state.log.length) {
    const event = state.log[state.checkpoint]
    processEvent(state, event)
    if (crashAfterWrite) {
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
      append(state, 12, 1)
      record(state, 'info', 'Twelve synthetic payment/refund events appended to the immutable source log.')
      consume(state)
      break
    case 'burst':
      append(state, 6, 1)
      record(state, 'info', 'Six source events appended. The consumer processes them only when it is online.')
      consume(state)
      break
    case 'duplicate': {
      const originals = state.log.filter((event, index, all) => all.findIndex(other => other.eventId === event.eventId) === index).slice(0, 4)
      if (!originals.length) { record(state, 'warning', 'No source events to duplicate. Add a batch first.'); break }
      for (const event of originals) state.log.push({ ...event, payload: { ...event.payload }, offset: state.log.length, status: 'pending', attempts: 0 })
      record(state, 'warning', `${originals.length} duplicate deliveries injected; event IDs are preserved.`)
      consume(state)
      break
    }
    case 'drift':
      append(state, 3, 2)
      record(state, 'warning', 'Three v2 events use valuePaise instead of amountPaise. The v1 contract quarantines them until the mapping is approved.')
      consume(state)
      break
    case 'crash':
      if (!state.online) { record(state, 'warning', 'Consumer is already stopped. Recover it to process the backlog.'); break }
      append(state, 4, 1)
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

export function run(actions: readonly Action[]) {
  return actions.reduce(transition, emptyState())
}

export function evidence(state: PipelineState) {
  const m = metrics(state)
  return [
    { id: 'E1', fact: `${m.sourceEvents} unique source events across ${m.deliveries} deliveries; monetary values use integer INR paise.` },
    { id: 'E2', fact: `Source net revenue ${m.expected} paise; warehouse net revenue ${m.actual} paise; gap ${m.gap} paise.` },
    { id: 'E3', fact: `${m.applied} warehouse rows, ${m.skipped} duplicate/replay processing attempts skipped, ${m.quarantined} quarantined deliveries.` },
    { id: 'E4', fact: `Consumer ${state.online ? 'online' : 'stopped'}, next unacknowledged offset ${state.checkpoint}, ${m.backlog} unacknowledged deliveries.` },
    { id: 'E5', fact: `Accepted contract: ${state.acceptV2 ? 'v1 and v2 with an explicitly approved field mapping' : 'v1 only'}.` },
    { id: 'E6', fact: `Reconciliation ${m.reconciled ? 'passes' : 'is incomplete'}. This is a deterministic in-browser lab with synthetic data, not a live Kafka or Debezium deployment.` },
  ]
}
