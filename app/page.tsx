import type { Metadata } from 'next'
import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { PipelineWorkspace } from '@/components/data/pipeline-workspace'
import { SiteFooter } from '@/components/site-footer'
import './pipeline.css'

export const metadata: Metadata = { title: 'Pipeline Black Box', description: 'Upload transaction CSVs, validate and deduplicate records, inspect rejected rows, and test pipeline recovery.' }
export default function PipelinePage() {
  return <><main id="main" className="page-in relative z-10 mx-auto max-w-7xl px-5 pb-24 pt-32 md:px-8 md:pt-40">
    <Link href="https://palashverma.tech/data" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-lime"><ArrowLeft className="size-4" aria-hidden /> Data Science</Link>
    <PipelineWorkspace />
  </main><SiteFooter /></>
}
