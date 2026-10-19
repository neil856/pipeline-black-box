import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { amountToMinor, csvText, importData, templateCSV, type UploadInput } from '../lib/pipeline/upload'
import { evidence, metrics, run, type Action } from '../lib/pipeline/engine'
import { POST } from '../app/api/pipeline/route'

function input(text = templateCSV): UploadInput {
  return { file: { name: 'transactions.csv', text }, mapping: { eventId: 'transaction_id', amount: 'amount', orderId: 'order_id', kind: 'type', currency: 'currency' }, currency: 'INR', units: 'major' }
}
function simple(text: string): UploadInput { return { file: { name: 'my-company.csv', text }, mapping: { eventId: 'id', amount: 'value' }, currency: 'USD', units: 'major' } }
const originalFetch = globalThis.fetch, originalKey = process.env.GEMINI_API_KEY
let caller = 0
function request(body: unknown) { return new Request('https://portfolio.test/api/pipeline', { method: 'POST', headers: { origin: 'https://portfolio.test', 'Content-Type': 'application/json', 'x-forwarded-for': `upload-test-${++caller}` }, body: JSON.stringify(body) }) }
afterEach(() => { globalThis.fetch = originalFetch; if (originalKey === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = originalKey })

test('uploaded template actually builds the expected clean ledger and counts a repeated transaction once', () => {
  const initial = run([], input())
  assert.equal(initial.mode, 'upload'); assert.equal(initial.log.length, 5); assert.equal(initial.ledger.length, 0); assert.equal(metrics(initial).backlog, 5)
  const result = run(['process-all'], input()), m = metrics(result)
  assert.equal(m.expected, 224900); assert.equal(m.actual, 224900); assert.equal(m.applied, 4); assert.equal(m.skipped, 1); assert.equal(m.reconciled, true)
  assert.equal(result.ledger.find(row => row.eventId === 'TX-1003')?.amount, -29950)
})
test('decimal parsing is exact and rejects ambiguous, unsafe and unsupported values', () => {
  for (const [text, expected] of [['0.10', 10], ['0.20', 20], ['-0.30', -30], ['1499.50', 149950], ['+12', 1200]] as const) assert.equal(amountToMinor(text, 'major'), expected)
  for (const text of ['1,200.00', '$12', '1e3', 'NaN', '', '1.001', '10000000001', '0x10']) assert.equal(amountToMinor(text, 'major'), null)
  assert.equal(amountToMinor('149950', 'minor'), 149950); assert.equal(amountToMinor('1.5', 'minor'), null)
  assert.equal(metrics(run(['burst'], simple('id,value\na,0.10\nb,0.20\nc,-0.30'))).actual, 0)
})
test('malformed rows are quarantined with their original payload and excluded from known totals', () => {
  const upload = simple('id,value,email\ngood,100.10,a@example.test\nbad,broken,b@example.test\n,2.00,c@example.test')
  const result = run(['burst'], upload), m = metrics(result)
  assert.equal(m.actual, 10010); assert.equal(m.expected, 10010); assert.equal(m.invalidRows, 2); assert.equal(m.quarantined, 2); assert.equal(m.reconciled, false)
  assert.equal(result.log[1].raw?.value, 'broken'); assert.match(result.log[1].issues!.join(' '), /Invalid amount/)
  assert.ok(evidence(result)[0].fact.includes('do not represent the entire file'))
  assert.equal(metrics(run(['burst', 'migrate', 'replay'], upload)).quarantined, 2)
})
test('conflicting repeated transaction IDs quarantine every copy regardless of input order', () => {
  for (const rows of ['a,100\na,200\nb,50', 'a,200\nb,50\na,100']) {
    const state = run(['burst'], simple('id,value\n' + rows)), m = metrics(state)
    assert.equal(m.actual, 5000); assert.equal(m.expected, 5000); assert.equal(m.quarantined, 2)
    assert.ok(state.log.filter(row => row.eventId === 'a').every(row => row.issues?.some(issue => issue.includes('Conflicting'))))
  }
})
test('mixed currencies, invalid type and negative payments cannot contaminate revenue', () => {
  const upload = input('transaction_id,order_id,amount,type,currency\na,o1,5,payment,USD\nb,o2,2,unknown,INR\nc,o3,-2,payment,INR\nd,o4,3,refund,INR')
  const state = run(['burst'], upload)
  assert.equal(metrics(state).quarantined, 3); assert.equal(metrics(state).actual, -300)
})
test('uploaded data uses only imported rows across batching and fault/recovery actions', () => {
  const upload = simple('id,value\n' + Array.from({ length: 245 }, (_, i) => `tx-${i},1.25`).join('\n'))
  let result = run(['burst'], upload)
  assert.equal(result.ledger.length, 100); assert.equal(metrics(result).backlog, 145)
  result = run(['burst', 'crash', 'recover', 'duplicate', 'replay'], upload)
  assert.equal(result.ledger.length, 245); assert.equal(metrics(result).actual, 30625); assert.equal(metrics(result).reconciled, true)
  assert.ok(result.log.every(row => row.eventId.startsWith('tx-')))
  assert.throws(() => run(['seed'], upload), /cannot be mixed/)
})
test('schema injection preserves uploaded raw fields and explicit migration repairs its copy', () => {
  const upload = simple('id,value\na,10\nb,20\nc,30\nd,40')
  const broken = run(['drift'], upload)
  assert.equal(metrics(broken).quarantined, 3); assert.equal(broken.log[0].raw?.value, '10')
  const fixed = run(['drift', 'migrate', 'replay'], upload)
  assert.equal(metrics(fixed).actual, 10000); assert.equal(metrics(fixed).reconciled, true)
  assert.equal(upload.file.text, 'id,value\na,10\nb,20\nc,30\nd,40')
})
test('quoted CSV, semicolon and TSV records share the actual upload pipeline', () => {
  for (const [text, expected] of [['id;value\na;12.30',1230], ['id\tvalue\na\t12.30',1230], ['id,value,note\n"id,1",12.30,"line 1\nline 2"',1230]] as const) assert.equal(metrics(run(['burst'], simple(text))).actual, expected)
})
test('field mappings, file size in bytes and 5,000-row bounds are enforced', () => {
  assert.throws(() => importData({ ...simple('id,value\na,1'), mapping: { eventId: 'id', amount: 'missing' } }), /exist/)
  assert.throws(() => importData({ ...simple('id,value\na,1'), mapping: { eventId: 'id', amount: 'id' } }), /separate/)
  assert.throws(() => importData(simple('id,value\n' + Array.from({ length: 5001 }, (_, i) => `a${i},1`).join('\n'))), /5,000/)
  assert.throws(() => importData(simple('id,value\na,' + '₹'.repeat(334000))), /1 MB/)
})
test('5,000 actual input rows reconcile with bounded batch processing', () => {
  const upload = simple('id,value\n' + Array.from({ length: 5000 }, (_, i) => `row-${i},1.01`).join('\n'))
  const state = run(Array(50).fill('burst') as Action[], upload)
  assert.equal(state.ledger.length, 5000); assert.equal(metrics(state).actual, 505000); assert.equal(metrics(state).reconciled, true)
})
test('CSV exports preserve records and prevent formula execution from text fields', () => {
  const csv = csvText(['id', 'amount'], [['=SUM(A1:A3)', -2.50], [' @bad', 2], ['comma,"quote', 1]])
  assert.ok(csv.includes('"\'=SUM(A1:A3)"')); assert.ok(csv.includes('"-2.5"')); assert.ok(csv.includes('"\' @bad"')); assert.ok(csv.includes('"comma,""quote"'))
})
test('uploaded API evidence is recomputed without sending raw records, identifiers or filenames to Gemini', async () => {
  process.env.GEMINI_API_KEY = 'private-test-key'
  const upload = simple('id,value,email\nTX-private-1,12.50,sensitive@example.test')
  globalThis.fetch = async (_url, init) => {
    const body = String(init?.body)
    for (const secret of ['TX-private-1','sensitive@example.test','my-company.csv','private-test-key']) assert.ok(!body.includes(secret), secret)
    assert.match(body, /1250/); assert.match(body, /USD/)
    return Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify({ summary: 'Uploaded revenue reconciles.', findings: [{ title: 'Balanced', explanation: 'The supplied valid rows reconcile.', evidenceIds: ['E2','E6'] }], nextSteps: ['Export the clean ledger.'] }) }] } }] })
  }
  const response = await POST(request({ actions: ['crash','recover'], upload })), data = await response.json()
  assert.equal(response.status, 200); assert.equal(data.metrics.actual, 1250); assert.equal(data.metrics.reconciled, true); assert.ok(data.report)
})
test('uploaded API permits initial unprocessed state and rejects synthetic mixing or invalid mappings', async () => {
  delete process.env.GEMINI_API_KEY
  const upload = simple('id,value\na,10')
  let response = await POST(request({ actions: [], upload })), data = await response.json()
  assert.equal(response.status, 200); assert.equal(data.metrics.backlog, 1); assert.equal(data.metrics.actual, 0)
  response = await POST(request({ actions: ['seed'], upload })); assert.equal(response.status, 400)
  response = await POST(request({ actions: ['burst'], upload: { ...upload, mapping: { eventId: 'id', amount: 'missing' } } })); assert.equal(response.status, 400)
})

test('crash injection skips invalid pending rows and stops only after an actual warehouse write', () => {
  const state = run(['crash'], simple('id,value\nbad,broken\ngood,10'))
  assert.equal(state.online, false); assert.equal(state.checkpoint, 1)
  assert.equal(state.ledger.length, 1); assert.equal(state.quarantine.length, 1)
  assert.ok(state.incidents.some(item => item.message.includes('after writing good')))
})
