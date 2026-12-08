'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useState } from 'react'
import { ArrowUpRight, Menu, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { siteConfig } from '@/lib/site-config'

const links = [
  { label: 'Dashboards', href: 'https://palashverma.tech/dashboards', id: 'dashboards' },
  { label: 'AI Lab', href: 'https://palashverma.tech/lab', id: 'lab' },
  { label: 'Data Science', href: 'https://palashverma.tech/data', id: 'data' },
  { label: 'About', href: 'https://palashverma.tech/#about', id: 'about' },
  { label: 'Experience', href: 'https://palashverma.tech/#experience', id: 'experience' },
  { label: 'Contact', href: 'https://palashverma.tech/#contact', id: 'contact' },
]

export function SiteNav() {
  const pathname = usePathname()
  const [active, setActive] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [scrolled, setScrolled] = useState(false)

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  useEffect(() => {
    setOpen(false)
    if (pathname !== '/') {
      if (pathname.startsWith('/projects')) {
        setActive(null)
      } else {
        setActive(pathname.startsWith('/lab') ? 'lab' : pathname.startsWith('/dashboards') ? 'dashboards' : pathname.startsWith('/data') ? 'data' : null)
      }
      return
    }
    const ids = ['work', 'lab-preview', 'data-preview', 'about', 'experience', 'contact']
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) setActive(e.target.id === 'lab-preview' ? 'lab' : e.target.id === 'data-preview' ? 'data' : e.target.id === 'work' ? 'dashboards' : e.target.id)
        }
      },
      { rootMargin: '-45% 0px -50% 0px' },
    )
    ids.forEach((id) => {
      const el = document.getElementById(id)
      if (el) observer.observe(el)
    })
    return () => observer.disconnect()
  }, [pathname])

  return (
    <header className="fixed inset-x-0 top-3 z-50 px-3 md:top-4 md:px-6">
      <nav
        aria-label="Primary"
        className={cn(
          'mx-auto flex max-w-6xl items-center justify-between rounded-lg border px-5 py-3.5 backdrop-blur-xl transition-all duration-500 md:px-8 md:py-5',
          scrolled ? 'border-border bg-background/75' : 'border-transparent bg-transparent',
        )}
      >
        <Link href="https://palashverma.tech" className="group flex items-center gap-2 text-lg font-medium tracking-tight" aria-label={`${siteConfig.name}, home`}>
          {siteConfig.name}
          <ArrowUpRight className="size-4 text-lime transition-transform duration-300 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:rotate-45" aria-hidden />
        </Link>

        <ul className="hidden items-center gap-1 lg:flex">
          {links.map((l) => (
            <li key={l.id}>
              <Link
                href={l.href}
                aria-current={active === l.id ? 'true' : undefined}
                className={cn(
                  'relative flex items-center gap-1.5 rounded-md px-3 py-2 text-sm transition-colors lg:px-4',
                  active === l.id ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {l.label}
                {l.id === 'lab' && <span className="size-1.5 rounded-full bg-lime" aria-hidden />}
                <span
                  aria-hidden
                  className={cn(
                    'absolute inset-x-4 -bottom-0.5 h-px origin-left bg-lime transition-transform duration-500',
                    active === l.id ? 'scale-x-100' : 'scale-x-0',
                  )}
                />
              </Link>
            </li>
          ))}
        </ul>

        <button
          type="button"
          className="lg:hidden"
          aria-label={open ? 'Close menu' : 'Open menu'}
          aria-expanded={open}
          aria-controls="mobile-menu"
          onClick={() => setOpen((o) => !o)}
        >
          {open ? <X className="size-5" /> : <Menu className="size-5" />}
        </button>
      </nav>

      {open && (
        <div id="mobile-menu" className="page-in mx-auto mt-2 max-w-6xl rounded-lg border border-border bg-background/95 p-3 backdrop-blur-xl lg:hidden">
          <ul className="flex flex-col">
            {links.map((l) => (
              <li key={l.id}>
                <Link href={l.href} onClick={() => setOpen(false)} className="flex items-center justify-between rounded-md px-3 py-3 text-base hover:bg-secondary">
                  {l.label}
                  <ArrowUpRight className="size-4 text-lime" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </header>
  )
}

