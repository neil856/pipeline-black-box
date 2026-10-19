import { z } from 'zod'
import { actionNames, evidence, metrics, run } from '@/lib/pipeline/engine'
import { explainPipeline } from '@/lib/pipeline/narrative'
import { hasGemini, RagError } from '@/lib/rag/gemini'
import { guard, readJSON, json, errorResponse } from '@/lib/rag/http'

export const maxDuration = 60
const schema = z.object({ actions: z.array(z.enum(actionNames)).min(1).max(100) }).strict()
export async function POST(request: Request) {
  try {
    guard(request, 'pipeline')
    const { actions } = await readJSON(request, schema)
    // Never trust client-supplied metrics. Reproduce the complete run on the server.
    const state = run(actions)
    const result = { metrics: metrics(state), evidence: evidence(state) }
    if (!hasGemini()) return json({ ...result, report: null, model: null, aiError: 'Gemini is not configured on this preview. Your computed evidence and replay remain available.' })
    try { return json({ ...result, ...await explainPipeline(state, request.signal), aiError: null }) }
    catch (error) {
      return json({ ...result, report: null, model: null, aiError: error instanceof RagError ? error.message.replace('switch to document search', 'review the computed evidence') : 'Gemini could not finish the report. Your computed evidence remains available.' })
    }
  } catch (error) { return errorResponse(error) }
}
