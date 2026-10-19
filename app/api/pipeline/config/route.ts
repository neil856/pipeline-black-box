import { hasGemini } from '@/lib/rag/gemini'
import { json } from '@/lib/rag/http'
export const dynamic = 'force-dynamic'
export function GET() { return json({ configured: hasGemini() }) }
