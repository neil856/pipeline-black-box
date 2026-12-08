'use client'

import { useEffect, useRef } from 'react'
import { useMotion } from './motion-provider'

/**
 * A trailing ring + ambient glow that follows the pointer. The native cursor stays visible.
 * Grows over interactive elements and shows an optional label from data-cursor="...".
 */
export function CursorFollower() {
  const { enabled, finePointer } = useMotion()
  const ring = useRef<HTMLDivElement>(null)
  const glow = useRef<HTMLDivElement>(null)
  const label = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    if (!enabled || !finePointer) return
    const target = { x: window.innerWidth / 2, y: window.innerHeight / 2 }
    const pos = { ...target }
    const glowPos = { ...target }
    let scale = 1
    let targetScale = 1
    let visible = false
    let frame = 0

    const onMove = (e: PointerEvent) => {
      target.x = e.clientX
      target.y = e.clientY
      if (!visible) {
        visible = true
        ring.current?.style.setProperty('opacity', '1')
        glow.current?.style.setProperty('opacity', '1')
      }
      const el = (e.target as HTMLElement | null)?.closest<HTMLElement>('a, button, [data-cursor], input, select, textarea')
      const text = el?.dataset.cursor ?? ''
      targetScale = el ? (text ? 3.2 : 1.8) : 1
      if (label.current) {
        label.current.textContent = text
        label.current.style.opacity = text ? '1' : '0'
      }
    }
    const onLeave = () => {
      visible = false
      ring.current?.style.setProperty('opacity', '0')
      glow.current?.style.setProperty('opacity', '0')
    }

    const tick = () => {
      pos.x += (target.x - pos.x) * 0.2
      pos.y += (target.y - pos.y) * 0.2
      glowPos.x += (target.x - glowPos.x) * 0.06
      glowPos.y += (target.y - glowPos.y) * 0.06
      scale += (targetScale - scale) * 0.15
      if (ring.current) ring.current.style.transform = `translate3d(${pos.x}px, ${pos.y}px, 0) translate(-50%, -50%) scale(${scale})`
      if (glow.current) glow.current.style.transform = `translate3d(${glowPos.x}px, ${glowPos.y}px, 0) translate(-50%, -50%)`
      frame = requestAnimationFrame(tick)
    }

    window.addEventListener('pointermove', onMove, { passive: true })
    document.documentElement.addEventListener('pointerleave', onLeave)
    frame = requestAnimationFrame(tick)
    return () => {
      window.removeEventListener('pointermove', onMove)
      document.documentElement.removeEventListener('pointerleave', onLeave)
      cancelAnimationFrame(frame)
    }
  }, [enabled, finePointer])

  if (!enabled || !finePointer) return null

  return (
    <div aria-hidden>
      <div
        ref={glow}
        className="pointer-events-none fixed left-0 top-0 z-0 size-[520px] rounded-full opacity-0 transition-opacity duration-500"
        style={{ background: 'radial-gradient(circle, rgba(200,230,140,0.07), transparent 60%)' }}
      />
      <div
        ref={ring}
        className="pointer-events-none fixed left-0 top-0 z-[80] flex size-8 items-center justify-center rounded-full border border-lime/70 opacity-0 mix-blend-difference transition-opacity duration-300"
      >
        <span
          ref={label}
          className="font-mono text-[4px] uppercase tracking-wider text-lime opacity-0 transition-opacity"
        />
      </div>
    </div>
  )
}
