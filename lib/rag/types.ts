export const LIMITS = { documents: 6, chunks: 80, fileBytes: 3_000_000, characters: 75_000, pages: 40, chunkSize: 1400, overlap: 180, question: 1500 } as const

export type Chunk = { id: string; documentId: string; title: string; page?: number; text: string; vector?: number[] }
export type DocumentInfo = { id: string; name: string; size: number; characters: number; pages: number }
export type Corpus = { version: 1; documents: DocumentInfo[]; chunks: Chunk[]; embeddingModel?: string }
export type Source = { chunk: Chunk; score: number; keywordScore: number; semanticScore?: number }
export type HistoryTurn = { role: 'user' | 'assistant'; text: string }
export type Answer = { answer: string; citations: string[]; sources: Source[]; queries: string[]; mode: 'gemini' | 'local'; elapsedMs: number; warning?: string }
export type ChatTurn = { id: string; question: string; result: Answer }
export type RagConfig = { configured: boolean; model: string; embeddingModel: string; limits: typeof LIMITS }
export const EMPTY_CORPUS: Corpus = { version: 1, documents: [], chunks: [] }
