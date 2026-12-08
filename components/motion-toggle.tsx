'use client'

import { Pause, Play } from 'lucide-react'
import { useMotion } from './motion-provider'

export function MotionToggle() {
  const { paused, togglePaused } = useMotion()
  return (
    <button
      type="button"
      onClick={togglePaused}
      aria-pressed={paused}
      className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-md border border-border bg-background/80 px-3 py-2 font-mono text-[11px] text-muted-foreground backdrop-blur-md transition-colors hover:border-lime/50 hover:text-foreground"
    >
      {paused ? <Play className="size-3.5" aria-hidden /> : <Pause className="size-3.5" aria-hidden />}
      {paused ? 'Resume motion' : 'Pause motion'}
    </button>
  )
}
