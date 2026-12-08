import { createRequire } from 'node:module'
import { mkdir, copyFile } from 'node:fs/promises'
const require = createRequire(import.meta.url)
await mkdir(new URL('../public/rag/', import.meta.url), { recursive: true })
await copyFile(require.resolve('pdfjs-dist/build/pdf.worker.min.mjs'), new URL('../public/rag/pdf.worker.min.mjs', import.meta.url))
