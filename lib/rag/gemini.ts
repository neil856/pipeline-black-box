// Imported only by server route handlers. Never expose this module to client components.
import { z } from 'zod'
import { setTimeout as delay } from 'node:timers/promises'
import { normalize } from './retrieval'

export class RagError extends Error {
  constructor(message: string, public status = 400, public upstreamStatus?: number) { super(message) }
}
export function modelConfig() {
  return { model: process.env.GEMINI_MODEL || 'gemini-3.6-flash', embeddingModel: process.env.GEMINI_EMBEDDING_MODEL || 'gemini-embedding-001' }
}
export function hasGemini() { return Boolean(process.env.GEMINI_API_KEY?.trim()) }

async function requestOnce(model: string, action: string, body: unknown, signal?: AbortSignal, timeoutMs = 55_000) {
  const key = process.env.GEMINI_API_KEY?.trim()
  if (!key) throw new RagError('Gemini answers are not enabled on this deployment. Document search is still available.', 503)
  if (!/^[a-zA-Z0-9._-]+$/.test(model)) throw new RagError('The server model configuration is invalid.', 503)
  let response: Response
  try {
    response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:${action}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify(body), cache: 'no-store', signal: AbortSignal.any([AbortSignal.timeout(timeoutMs), ...(signal ? [signal] : [])]),
    })
  } catch (error) {
    if (signal?.aborted) throw new RagError('Request cancelled.', 499)
    throw new RagError(error instanceof Error && error.name === 'TimeoutError' ? 'Gemini took too long. Please try a shorter question.' : 'Gemini could not be reached. Please try again.', 502, 0)
  }
  if (!response.ok) {
    // Log only routing metadata, never keys, prompts, datasets or provider bodies.
    console.warn('gemini_request_failed', { model, action, status: response.status })
    const messages: Record<number, string> = {
      400: 'Gemini could not process this request. Check the model configuration or use a shorter input.',
      401: 'The server’s Gemini key was not accepted.',
      403: 'The Gemini project cannot access this feature. The owner needs to check model access and billing.',
      404: 'The configured Gemini model is unavailable. The owner needs to update the model setting.',
      429: 'Gemini’s request quota is busy or exhausted. Try again later, or switch to document search.',
    }
    throw new RagError(messages[response.status] || 'Gemini is temporarily unavailable. Please try again.', response.status === 429 ? 429 : 502, response.status)
  }
  return response.json()
}

// One bounded availability policy shared by structured output, chat and media.
// Explicit-model callers already own retries; never multiply their attempts.
export async function requestGemini(model: string, action: string, body: unknown, signal?: AbortSignal, timeoutMs = 55_000, resilient = true) {
  const fallback = process.env.GEMINI_FALLBACK_MODEL?.trim() || (model === 'gemini-3.6-flash' ? 'gemini-3.8-flash' : 'gemini-3.6-flash')
  const canFallback = action === 'generateContent' && !/image/.test(model) && fallback !== model
  const models = resilient ? [model, model, ...(canFallback ? [fallback] : [])] : [model]
  const deadline = Date.now() + timeoutMs
  for (let attempt = 0; attempt < models.length; attempt++) {
    if (signal?.aborted) throw new RagError('Request cancelled.', 499)
    try {
      const remaining = deadline - Date.now()
      if (remaining <= 0) throw new RagError('Gemini took too long. Please try a shorter question.', 502, 0)
      const data = await requestOnce(models[attempt], action, body, signal, Math.min(remaining, resilient && attempt < models.length - 1 ? Math.floor(timeoutMs / models.length) : timeoutMs))
      return { ...data, usedModel: models[attempt] }
    } catch (error) {
      if (signal?.aborted) throw new RagError('Request cancelled.', 499)
      const status = error instanceof RagError ? error.upstreamStatus : undefined
      const transient = status === 0 || status === 408 || (status !== undefined && status >= 500)
      const missing = status === 404 && canFallback
      if ((!transient && !missing) || attempt === models.length - 1 || deadline - Date.now() < 1000) throw error
      // A missing model cannot recover by retrying the identical model.
      if (missing && attempt === 0) attempt++
      await delay(400 * 2 ** attempt + Math.random() * 200, undefined, { signal }).catch(() => { throw new RagError('Request cancelled.', 499) })
    }
  }
  throw new RagError('Gemini is temporarily unavailable. Please try again.', 502)
}

export async function embed(texts: string[], model: string, task: 'RETRIEVAL_DOCUMENT' | 'RETRIEVAL_QUERY', signal?: AbortSignal): Promise<number[][]> {
  const all: number[][] = []
  // 20 at a time bounds upstream requests and response size.
  for (let start = 0; start < texts.length; start += 20) {
    const batch = texts.slice(start, start + 20)
    const data = await requestGemini(model, 'batchEmbedContents', { requests: batch.map(text => ({
      model: `models/${model}`,
      content: { parts: [{ text: model.startsWith('gemini-embedding-2') ? `${task === 'RETRIEVAL_QUERY' ? 'task: search result | query: ' : 'title: none | text: '}${text}` : text }] },
      outputDimensionality: 768,
      ...(model === 'gemini-embedding-001' ? { taskType: task } : {}),
    })) }, signal)
    const parsed = z.object({ embeddings: z.array(z.object({ values: z.array(z.number().finite()).length(768) })).length(batch.length) }).safeParse(data)
    if (!parsed.success) throw new RagError('Gemini returned an incomplete embedding. Please retry indexing.', 502)
    try { all.push(...parsed.data.embeddings.map(e => normalize(e.values))) }
    catch { throw new RagError('Gemini returned an invalid embedding. Please retry indexing.', 502) }
  }
  return all
}

// Remove decoder-only size bounds; the complete Zod contract validates output.
export function compactGenerationSchema(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(compactGenerationSchema)
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).filter(([key]) => !['$schema','minItems','maxItems','minLength','maxLength'].includes(key)).map(([key,item]) => [key,compactGenerationSchema(item)]))
  return value
}

export async function generateJSON<T>(prompt: string, system: string, schema: z.ZodType<T>, jsonSchema: Record<string, unknown>, signal?: AbortSignal, maxOutputTokens = 4096, options: { model?: string; timeoutMs?: number; onModel?: (model: string) => void } = {}): Promise<T> {
  const data = await requestGemini(options.model || modelConfig().model, 'generateContent', {
    systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0.2, maxOutputTokens, responseMimeType: 'application/json', responseJsonSchema: jsonSchema },
  }, signal, options.timeoutMs, !options.model)
  options.onModel?.(data.usedModel)
  const candidate = data.candidates?.[0]
  if (!candidate || candidate.finishReason === 'MAX_TOKENS') throw new RagError('Gemini could not finish a supported answer. Try a shorter question.', 422)
  const text = (candidate.content?.parts || []).filter((p: { text?: string; thought?: boolean }) => p.text && !p.thought).map((p: { text: string }) => p.text).join('')
  try {
    const parsed = schema.safeParse(JSON.parse(text))
    if (parsed.success) return parsed.data
    console.warn('gemini_response_invalid', { model: data.usedModel, finishReason: candidate.finishReason, characters: text.length, issues: parsed.error.issues.map(issue => ({ path: issue.path.join('.'), code: issue.code })) })
  } catch {
    console.warn('gemini_response_invalid', { model: data.usedModel, finishReason: candidate.finishReason, characters: text.length, invalidJSON: true })
  }
  throw new RagError('Gemini returned an unreadable response. Please try again.', 502)
}
