import Link from 'next/link'
import { siteConfig } from '@/lib/site-config'

export function SiteFooter() {
  return (
    <footer className="relative overflow-hidden border-t border-border pb-20 pt-20">
      <div className="mx-auto max-w-6xl px-5 md:px-8">
        <p className="select-none text-[18vw] font-medium leading-none tracking-tighter text-foreground/[0.06] md:text-[12rem]" aria-hidden>
          Palash<span className="font-serif italic text-lime/30">.</span>
        </p>
        <div className="mt-10 flex flex-col justify-between gap-6 border-t border-border pt-8 text-sm text-muted-foreground md:flex-row md:items-center">
          <p>
            © {new Date().getFullYear()} {siteConfig.name}
          </p>
          <nav aria-label="Footer" className="flex flex-wrap gap-6">
            <Link href="https://palashverma.tech/dashboards" className="hover:text-lime">Dashboards</Link>
            <Link href="https://palashverma.tech/lab" className="hover:text-lime">AI Lab</Link>
            <Link href="https://palashverma.tech/data" className="hover:text-lime">Data Science</Link>
            <Link href="https://palashverma.tech/#about" className="hover:text-lime">About</Link>
            <Link href="https://palashverma.tech/#experience" className="hover:text-lime">Experience</Link>
            <Link href="https://palashverma.tech/#contact" className="hover:text-lime">Contact</Link>
            {siteConfig.socials.map((s) => (
              <a key={s.href} href={s.href} target="_blank" rel="noreferrer" className="hover:text-lime">
                {s.label}
              </a>
            ))}
          </nav>
        </div>
      </div>
    </footer>
  )
}

