import type { Metadata } from 'next'
import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { PipelineWorkspace } from '@/components/data/pipeline-workspace'
import { SiteFooter } from '@/components/site-footer'
import './pipeline.css'

export const metadata: Metadata = { title: 'Pipeline Black Box', description: 'Break a synthetic event pipeline, inspect the evidence, and recover without double-counting revenue.' }
export default function PipelinePage() {
  return <><main id="main" className="page-in relative z-10 mx-auto max-w-7xl px-5 pb-24 pt-32 md:px-8 md:pt-40">
    <Link href="/data" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-lime"><ArrowLeft className="size-4" aria-hidden /> Data Engineering / Data Science</Link>
    <PipelineWorkspace />
  </main><SiteFooter /></>
}
