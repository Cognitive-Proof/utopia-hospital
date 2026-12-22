'use client'

import Link from 'next/link'

import { signOut, useSession } from '@/lib/auth-client'

export function Nav() {
  const { data: session, isPending } = useSession()
  return (
    <nav className="nav">
      <Link href="/#tests">Tests</Link>
      {isPending ? null : session ? (
        <>
          <Link href="/results">My results</Link>
          <span className="nav-user">{session.user.name}</span>
          <button
            className="button button-plain"
            onClick={async () => {
              await signOut()
              window.location.assign('/')
            }}
          >
            Sign out
          </button>
        </>
      ) : (
        <Link href="/sign-in" className="button">
          Sign in
        </Link>
      )}
    </nav>
  )
}
