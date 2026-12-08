import { createHash } from 'node:crypto'
import { z } from 'zod'
import { RagError } from './gemini'

// Best-effort per-instance abuse protection. Not a shared/global quota.
// Provider quotas and Vercel Firewall are the deployment-level controls.
const windows = new Map<string, { count: number; reset: number }>()
export function guard(request: Request, kind: 'index' | 'ask' | 'convert' | 'assistant' | 'detective' | 'pipeline' | 'feedback' | 'experiment' | 'catalog' | 'sql') {
  const origin = request.headers.get('origin')
  // Next.js can construct request.url with its internal hostname behind a proxy.
  // The Host header identifies the site the browser actually requested.
  let sameSite = false
  try {
    const parsed = new URL(origin || '')
    const host = request.headers.get('host') || new URL(request.url).host
    sameSite = ['http:', 'https:'].includes(parsed.protocol) && parsed.host === host
  } catch { /* Missing or malformed origins are rejected below. */ }
  if (!sameSite) throw new RagError('Only requests from this site are accepted.', 403)
  if (!request.headers.get('content-type')?.startsWith('application/json')) throw new RagError('Send a JSON request.', 415)
  const ip = request.headers.get('x-vercel-forwarded-for') || request.headers.get('x-forwarded-for') || 'local'
  const id = `${kind}:${createHash('sha256').update(ip).digest('hex')}`
  const now = Date.now()
  for (const [key, value] of windows) if (value.reset < now) windows.delete(key)
  if (windows.size >= 5000 && !windows.has(id)) throw new RagError('The demo is busy. Please try again shortly.', 429)
  const value = windows.get(id) || { count: 0, reset: now + 60_000 }
  if (++value.count > (kind === 'index' ? 5 : kind === 'convert' ? 3 : kind === 'assistant' ? 6 : ['detective','pipeline','feedback','experiment','catalog','sql'].includes(kind) ? 4 : 12)) throw new RagError('Please wait a minute before sending more requests.', 429)
  windows.set(id, value)
}
export async function readJSON<T>(request: Request, schema: z.ZodType<T>): Promise<T> {
  const maximum = 2_800_000
  if (Number(request.headers.get('content-length') || 0) > maximum) throw new RagError('This workspace is too large. Remove a document and try again.', 413)
  const reader = request.body?.getReader()
  if (!reader) throw new RagError('The request is empty.')
  const parts: Uint8Array[] = []
  let length = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      length += value.byteLength
      if (length > maximum) { await reader.cancel(); throw new RagError('This workspace is too large. Remove a document and try again.', 413) }
      parts.push(value)
    }
  } finally { reader.releaseLock() }
  const bytes = new Uint8Array(length)
  let offset = 0
  for (const part of parts) { bytes.set(part, offset); offset += part.length }
  let data: unknown
  try { data = JSON.parse(new TextDecoder().decode(bytes)) } catch { throw new RagError('The request is not valid JSON.') }
  const parsed = schema.safeParse(data)
  if (!parsed.success) throw new RagError('Invalid request. Check the document limits and re-index your workspace.')
  return parsed.data
}
export function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } })
}
export function errorResponse(error: unknown) {
  if (error instanceof RagError) return json({ error: error.message }, error.status)
  console.error('[rag] Unexpected request failure', { type: error instanceof Error ? error.name : 'unknown' })
  return json({ error: 'Something went wrong. Your documents are still in your browser. Please retry.' }, 500)
}
