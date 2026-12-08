import { Analytics } from '@vercel/analytics/next'
import type { Metadata, Viewport } from 'next'
import { Geist, Instrument_Serif, JetBrains_Mono } from 'next/font/google'
import { MotionProvider } from '@/components/motion-provider'
import { SiteNav } from '@/components/site-nav'
import { ReadingProgress } from '@/components/reading-progress'
import { CursorFollower } from '@/components/cursor-follower'
import { MotionToggle } from '@/components/motion-toggle'
import { siteConfig } from '@/lib/site-config'
import './globals.css'

const geist = Geist({ subsets: ['latin'], variable: '--font-geist' })
const instrument = Instrument_Serif({
  subsets: ['latin'],
  weight: '400',
  style: ['normal', 'italic'],
  variable: '--font-instrument',
})
const jetbrains = JetBrains_Mono({ subsets: ['latin'], variable: '--font-jetbrains' })

export const metadata: Metadata = {
  title: {
    default: `Pipeline Black Box — ${siteConfig.name}`,
    template: `%s — ${siteConfig.name}`,
  },
  description: siteConfig.description,
  icons: {
    icon: [
      { url: '/favicon.ico?v=pv2', sizes: '16x16 32x32 48x48', type: 'image/x-icon' },
      { url: '/pv-icon-32.png', sizes: '32x32', type: 'image/png' },
      { url: '/pv-icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/pv-icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    shortcut: '/favicon.ico?v=pv2',
    apple: [{ url: '/pv-icon-180.png', sizes: '180x180', type: 'image/png' }],
  },
  openGraph: {
    title: 'Pipeline Black Box',
    description: siteConfig.description,
    type: 'website',
  },
}

export const viewport: Viewport = {
  colorScheme: 'dark',
  themeColor: '#0c0e0a',
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${geist.variable} ${instrument.variable} ${jetbrains.variable} bg-background`}>
      <body className="grain font-sans">
        <MotionProvider>
          <a
            href="#main"
            className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-md focus:bg-lime focus:px-4 focus:py-2 focus:text-primary-foreground"
          >
            Skip to content
          </a>
          <ReadingProgress />
          <SiteNav />
          {children}
          <CursorFollower />
          <MotionToggle />
        </MotionProvider>
        {process.env.NODE_ENV === 'production' && <Analytics />}
      </body>
    </html>
  )
}
