import { LIMITS, type Chunk, type Source } from './types'

const STOP = new Set('a an and are as at be by can do does for from has have how i in is it its me of on or our that the their them there these this to was we what when where which who why will with you your'.split(' '))
export function tokens(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).filter(t => t.length > 1 && !STOP.has(t)).map(t => {
    // Conservative English inflections keep “return”, “returns”, and “returned” searchable together.
    // Leave non-Latin terms intact.
    if (!/^[a-z]+$/.test(t)) return t
    if (t.length > 5 && t.endsWith('ies')) return t.slice(0, -3) + 'y'
    if (t.length > 5 && t.endsWith('ed')) return t.slice(0, -2)
    if (t.length > 4 && t.endsWith('s') && !t.endsWith('ss')) return t.slice(0, -1)
    return t
  })
}

/** Paragraph/sentence boundaries where possible; bounded overlap retains context. */
export function chunkText(text: string, documentId: string, title: string, page?: number, offset = 0): Chunk[] {
  const clean = text.replace(/\r\n?/g, '\n').replace(/\0/g, '').trim()
  const chunks: Chunk[] = []
  let start = 0
  while (start < clean.length) {
    let end = Math.min(start + LIMITS.chunkSize, clean.length)
    if (end < clean.length) {
      const part = clean.slice(start, end)
      const boundary = Math.max(part.lastIndexOf('\n\n'), part.lastIndexOf('. '), part.lastIndexOf('。'))
      const word = part.lastIndexOf(' ')
      if (boundary > LIMITS.chunkSize * 0.55) end = start + boundary + 1
      else if (word > LIMITS.chunkSize * 0.7) end = start + word
    }
    const passage = clean.slice(start, end).trim()
    if (passage) chunks.push({ id: `${documentId}-${offset + chunks.length + 1}`, documentId, title, page, text: passage })
    if (end === clean.length) break
    start = Math.max(start + 1, end - LIMITS.overlap)
  }
  return chunks
}

export function normalize(vector: number[]): number[] {
  const norm = Math.sqrt(vector.reduce((sum, x) => sum + x * x, 0))
  if (!norm || !Number.isFinite(norm)) throw new Error('Invalid embedding vector.')
  return vector.map(x => x / norm)
}
export function cosine(a: number[], b: number[]): number {
  if (a.length !== b.length) return 0
  let value = 0
  for (let i = 0; i < a.length; i++) value += a[i] * b[i]
  return value
}

/** BM25 + cosine rankings, fused with reciprocal-rank fusion. Scores are not probabilities. */
export function retrieve(chunks: Chunk[], queries: string[], queryVectors: number[][] = [], limit = 8): Source[] {
  if (!chunks.length) return []
  const bag = chunks.map(c => tokens(c.text))
  const avg = bag.reduce((sum, t) => sum + t.length, 0) / bag.length || 1
  const docFrequency = new Map<string, number>()
  bag.forEach(t => new Set(t).forEach(word => docFrequency.set(word, (docFrequency.get(word) || 0) + 1)))
  const keyword = chunks.map(() => 0)
  const semantic = chunks.map(() => -1)
  const fused = chunks.map(() => 0)
  for (const query of queries) {
    const words = [...new Set(tokens(query))]
    const scores = bag.map(terms => words.reduce((sum, word) => {
      const frequency = terms.filter(t => t === word).length
      const idf = Math.log(1 + (chunks.length - (docFrequency.get(word) || 0) + 0.5) / ((docFrequency.get(word) || 0) + 0.5))
      return sum + idf * (frequency * 2.2) / (frequency + 1.2 * (0.25 + 0.75 * terms.length / avg))
    }, 0))
    scores.forEach((s, i) => { keyword[i] = Math.max(keyword[i], s) })
    scores.map((score, index) => ({ score, index })).filter(x => x.score > 0).sort((a, b) => b.score - a.score).forEach((x, rank) => { fused[x.index] += 1 / (60 + rank + 1) })
  }
  for (const vector of queryVectors) {
    const scores = chunks.map((c, index) => ({ index, score: c.vector ? cosine(c.vector, vector) : -1 }))
    scores.forEach(x => { semantic[x.index] = Math.max(semantic[x.index], x.score) })
    scores.filter(x => x.score > 0).sort((a, b) => b.score - a.score).forEach((x, rank) => { fused[x.index] += 1 / (60 + rank + 1) })
  }
  return chunks.map((chunk, index) => ({ chunk, score: fused[index], keywordScore: keyword[index], semanticScore: semantic[index] > -1 ? semantic[index] : undefined }))
    .filter(x => x.score > 0).sort((a, b) => b.score - a.score).slice(0, limit)
}

export function reciprocalRank(sources: Source[], relevant: string[]): number {
  const rank = sources.findIndex(s => relevant.includes(s.chunk.id) || relevant.includes(s.chunk.documentId))
  return rank < 0 ? 0 : 1 / (rank + 1)
}

/** Deterministic PCA via a centered Gram matrix. Projection is exploratory, not a quality score. */
export function projectVectors(chunks: Chunk[], dimensions = 3): number[][] {
  const vectors = chunks.map(c => c.vector)
  if (vectors.length < 2 || vectors.some(v => !v)) return []
  const n = vectors.length, d = vectors[0]!.length
  const mean = Array.from({ length: d }, (_, j) => vectors.reduce((sum, v) => sum + v![j], 0) / n)
  const centered = vectors.map(v => v!.map((x, j) => x - mean[j]))
  const gram = centered.map(a => centered.map(b => cosine(a, b)))
  const result = Array.from({ length: n }, () => [] as number[])
  for (let dim = 0; dim < dimensions; dim++) {
    let v = Array.from({ length: n }, (_, i) => Math.sin((i + 1) * (dim + 1.37)))
    for (let iteration = 0; iteration < 60; iteration++) {
      const next = gram.map(row => cosine(row, v))
      const length = Math.sqrt(next.reduce((sum, x) => sum + x * x, 0))
      if (length < 1e-10) { v = v.map(() => 0); break }
      v = next.map(x => x / length)
    }
    const lambda = Math.max(0, cosine(v, gram.map(row => cosine(row, v))))
    result.forEach((row, i) => row.push(v[i] * Math.sqrt(lambda)))
    gram.forEach((row, i) => row.forEach((_, j) => { row[j] -= lambda * v[i] * v[j] }))
  }
  return result
}
