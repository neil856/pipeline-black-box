import { DataError } from '@/lib/detective/engine'
import { z } from 'zod'
import { actionNames, evidence, metrics, run } from '@/lib/pipeline/engine'
import { explainPipeline } from '@/lib/pipeline/narrative'
import { hasGemini, RagError } from '@/lib/rag/gemini'
import { guard, readJSON, json, errorResponse } from '@/lib/rag/http'

export const maxDuration = 60
const column = z.string().min(1).max(100)
const uploadSchema = z.object({
  file: z.object({ name: z.string().min(1).max(200), text: z.string().min(1).max(1_000_000) }).strict(),
  mapping: z.object({ eventId: column, amount: column, orderId: column.optional(), kind: column.optional(), currency: column.optional() }).strict(),
  currency: z.enum(['INR', 'USD', 'EUR', 'GBP']), units: z.enum(['major', 'minor']),
}).strict()
const schema = z.object({ actions: z.array(z.enum(actionNames)).max(100), upload: uploadSchema.optional() }).strict()
  .refine(input => input.actions.length > 0 || input.upload !== undefined)
  .refine(input => !input.upload || !input.actions.includes('seed'))
export async function POST(request: Request) {
  try {
    guard(request, 'pipeline')
    const { actions, upload } = await readJSON(request, schema)
    // Never trust client-supplied metrics. Reproduce the complete run on the server.
    const state = run(actions, upload)
    const result = { metrics: metrics(state), evidence: evidence(state) }
    if (!hasGemini()) return json({ ...result, report: null, model: null, aiError: 'Gemini is not configured on this preview. Your computed evidence and replay remain available.' })
    try { return json({ ...result, ...await explainPipeline(state, request.signal), aiError: null }) }
    catch (error) {
      return json({ ...result, report: null, model: null, aiError: error instanceof RagError ? error.message.replace('switch to document search', 'review the computed evidence') : 'Gemini could not finish the report. Your computed evidence remains available.' })
    }
  } catch (error) { if (error instanceof DataError) return json({ error: error.message }, 400); return errorResponse(error) }
}
