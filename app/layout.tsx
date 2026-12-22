import type { Metadata, Viewport } from 'next'
import Link from 'next/link'

import { Nav } from './nav'
import './globals.css'

export const metadata: Metadata = {
  title: { default: 'Utopia Hospital', template: '%s · Utopia Hospital' },
  description: 'Laboratory tests for the citizens of Utopia. Every result is accurate.',
  icons: { icon: '/logo.svg' },
}
export const viewport: Viewport = { width: 'device-width', initialScale: 1 }

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header className="header">
          <div className="wrap header-inner">
            <Link href="/" className="brand">
              <img src="/logo.svg" alt="" width={40} height={40} />
              Utopia Hospital
            </Link>
            <Nav />
          </div>
        </header>
        <main className="wrap main">{children}</main>
        <footer className="footer">
          <div className="wrap">
            <p>
              Utopia is a fictional country and this is not a real hospital. Every result is test data, not medical advice. The ranges are the
              furthest extremes people are documented to have survived: they are not normal, safe or something to aim for. If you are unwell,
              see a real doctor.
            </p>
          </div>
        </footer>
      </body>
    </html>
  )
}
