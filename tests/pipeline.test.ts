import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { emptyState, evidence, metrics, run, transition, type Action } from '../lib/pipeline/engine'
import { POST } from '../app/api/pipeline/route'
import { GET } from '../app/api/pipeline/config/route'

const originalFetch = globalThis.fetch, originalKey = process.env.GEMINI_API_KEY
afterEach(() => { globalThis.fetch = originalFetch; if (originalKey === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = originalKey })
let caller = 0
function request(body: unknown, origin = 'https://portfolio.test') { return new Request('https://portfolio.test/api/pipeline', { method: 'POST', headers: { origin, 'Content-Type': 'application/json', 'x-forwarded-for': `pipeline-test-${++caller}` }, body: JSON.stringify(body) }) }
const report = { summary: 'The warehouse is reconciled.', findings: [{ title: 'Balanced ledger', explanation: 'Source and warehouse agree.', evidenceIds: ['E2', 'E6'] }], nextSteps: ['Test a duplicate delivery.'] }
const mockGemini = (result: unknown) => Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(result) }] } }] })

test('baseline ledger reconciles payments and refunds using integer paise', () => {
  const state = run(['seed']), m = metrics(state)
  assert.equal(m.sourceEvents, 12); assert.equal(m.applied, 12); assert.equal(m.gap, 0); assert.equal(m.reconciled, true)
  assert.ok(state.ledger.some(row => row.kind === 'refund' && row.amount < 0))
  assert.ok(state.ledger.every(row => Number.isSafeInteger(row.amount)))
})
test('duplicates never change source or warehouse revenue', () => {
  const before = metrics(run(['seed'])), after = metrics(run(['seed', 'duplicate']))
  assert.equal(after.actual, before.actual); assert.equal(after.expected, before.expected)
  assert.equal(after.deliveries, 16); assert.equal(after.applied, 12); assert.equal(after.skipped, 4)
})
test('schema drift quarantines events and approval reprocesses them without loss', () => {
  const state = run(['seed', 'drift'])
  assert.equal(metrics(state).quarantined, 3); assert.notEqual(metrics(state).gap, 0)
  assert.equal(metrics(state).backlog, 0)
  const fixed = transition(state, 'migrate')
  assert.equal(metrics(fixed).quarantined, 0); assert.equal(metrics(fixed).reconciled, true)
  assert.equal(state.acceptV2, false); assert.equal(state.quarantine.length, 3)
})
test('crash after warehouse commit leaves acknowledgement behind and recovery is idempotent', () => {
  const crashed = run(['seed', 'crash'])
  assert.equal(crashed.online, false); assert.equal(crashed.checkpoint, 12); assert.equal(crashed.ledger.length, 13)
  assert.equal(metrics(crashed).backlog, 4)
  const fixed = transition(crashed, 'recover')
  assert.equal(fixed.ledger.length, 16); assert.equal(metrics(fixed).skipped, 1); assert.equal(metrics(fixed).reconciled, true)
})
test('events accumulate during outage and are processed only after recovery', () => {
  const state = run(['seed', 'crash', 'burst', 'burst'])
  assert.equal(state.ledger.length, 13); assert.equal(metrics(state).backlog, 16)
  assert.equal(metrics(transition(state, 'recover')).reconciled, true)
})
test('full incident scenario requires recovery and contract migration', () => {
  const actions: Action[] = ['seed', 'duplicate', 'drift', 'crash', 'burst']
  assert.equal(metrics(run(actions)).quarantined, 3)
  assert.equal(metrics(run([...actions, 'recover'])).reconciled, false)
  assert.equal(metrics(run([...actions, 'recover', 'migrate', 'replay'])).reconciled, true)
})
test('replaying an acknowledged log does not multiply ledger writes', () => {
  const state = run(['seed', 'drift', 'migrate']), fixed = run(['seed', 'drift', 'migrate', 'replay', 'replay'])
  assert.deepEqual(fixed.ledger, state.ledger); assert.equal(metrics(fixed).reconciled, true)
})
test('migration during an outage can be completed with recover and replay', () => {
  const state = run(['seed', 'drift', 'crash', 'migrate', 'recover', 'replay'])
  assert.equal(metrics(state).reconciled, true)
})
test('randomized action sequences preserve uniqueness and recover completely', () => {
  const options: Action[] = ['burst', 'duplicate', 'drift', 'crash', 'recover', 'migrate', 'replay']
  for (let seed = 1; seed <= 30; seed++) {
    let random = seed, state = transition(emptyState(), 'seed')
    for (let i = 0; i < 30; i++) {
      random = (random * 1664525 + 1013904223) >>> 0
      state = transition(state, options[random % options.length])
      assert.equal(new Set(state.ledger.map(row => row.eventId)).size, state.ledger.length)
      assert.ok(state.checkpoint <= state.log.length)
    }
    for (const action of ['recover', 'migrate', 'replay'] as const) state = transition(state, action)
    assert.equal(metrics(state).reconciled, true)
  }
})
test('runs are reproducible, bounded and expose evidence IDs', () => {
  const actions: Action[] = ['seed', 'duplicate', 'crash', 'recover']
  assert.deepEqual(run(actions), run(actions))
  assert.deepEqual(evidence(run(actions)).map(item => item.id), ['E1', 'E2', 'E3', 'E4', 'E5', 'E6'])
  assert.throws(() => run(Array(101).fill('burst')), /100 actions/)
})
test('missing Gemini leaves the independently recomputed evidence usable', async () => {
  delete process.env.GEMINI_API_KEY
  globalThis.fetch = async () => { throw Error('Must not call provider') }
  const response = await POST(request({ actions: ['seed', 'drift'] })), data = await response.json()
  assert.equal(response.status, 200); assert.equal(data.metrics.quarantined, 3); assert.equal(data.report, null); assert.match(data.aiError, /not configured/)
})
test('API rejects foreign origins, unrecognized actions, oversized histories and supplied metrics', async () => {
  assert.equal((await POST(request({ actions: ['seed'] }, 'https://foreign.test'))).status, 403)
  for (const input of [{ actions: ['hack'] }, { actions: Array(101).fill('burst') }, { actions: [] }, { actions: ['seed'], metrics: { gap: 0 } }]) assert.equal((await POST(request(input))).status, 400)
})
test('Gemini receives computed evidence and returns a validated cited report', async () => {
  process.env.GEMINI_API_KEY = 'test-private-key'
  globalThis.fetch = async (_url, init) => {
    const body = JSON.parse(String(init?.body))
    assert.match(body.contents[0].parts[0].text, /Source net revenue/)
    assert.equal(String(init?.body).includes('test-private-key'), false)
    return mockGemini(report)
  }
  const response = await POST(request({ actions: ['seed'] })), data = await response.json()
  assert.deepEqual(data.report, report); assert.equal(data.metrics.reconciled, true)
  assert.equal(JSON.stringify(data).includes('test-private-key'), false)
})
test('invalid AI evidence citations and provider quota errors retain computed results', async () => {
  process.env.GEMINI_API_KEY = 'test-private-key'
  globalThis.fetch = async () => mockGemini({ ...report, findings: [{ ...report.findings[0], evidenceIds: ['invented'] }] })
  let data = await (await POST(request({ actions: ['seed'] }))).json()
  assert.equal(data.report, null); assert.equal(data.metrics.reconciled, true)
  let calls = 0
  globalThis.fetch = async () => { calls++; return new Response('private provider body', { status: 429 }) }
  data = await (await POST(request({ actions: ['seed'] }))).json()
  assert.equal(calls, 1); assert.equal(data.report, null); assert.match(data.aiError, /quota/); assert.equal(JSON.stringify(data).includes('private provider body'), false)
})
test('pipeline config discloses availability without credentials', async () => {
  process.env.GEMINI_API_KEY = 'test-private-key'
  const text = await GET().text()
  assert.equal(JSON.parse(text).configured, true); assert.equal(text.includes('test-private-key'), false)
})
