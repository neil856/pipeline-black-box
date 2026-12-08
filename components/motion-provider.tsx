'use client'

import { createContext, useContext, useEffect, useState, useSyncExternalStore } from 'react'

type MotionState = {
  /** True when animations should run (not reduced-motion and not paused by the user). */
  enabled: boolean
  /** True when the device has a precise, hover-capable pointer. */
  finePointer: boolean
  paused: boolean
  togglePaused: () => void
}

const MotionContext = createContext<MotionState>({
  enabled: false,
  finePointer: false,
  paused: false,
  togglePaused: () => {},
})

function useMedia(query: string) {
  return useSyncExternalStore(
    (cb) => {
      const mql = window.matchMedia(query)
      mql.addEventListener('change', cb)
      return () => mql.removeEventListener('change', cb)
    },
    () => window.matchMedia(query).matches,
    () => false,
  )
}

export function MotionProvider({ children }: { children: React.ReactNode }) {
  const reduced = useMedia('(prefers-reduced-motion: reduce)')
  const finePointer = useMedia('(hover: hover) and (pointer: fine)')
  const [paused, setPaused] = useState(false)

  useEffect(() => {
    document.documentElement.dataset.motion = paused ? 'paused' : 'on'
  }, [paused])

  return (
    <MotionContext.Provider
      value={{
        enabled: !reduced && !paused,
        finePointer,
        paused,
        togglePaused: () => setPaused((p) => !p),
      }}
    >
      {children}
    </MotionContext.Provider>
  )
}

export function useMotion() {
  return useContext(MotionContext)
}
