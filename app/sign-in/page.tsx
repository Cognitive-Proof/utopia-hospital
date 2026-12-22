'use client'

import { useSearchParams } from 'next/navigation'
import { Suspense, useState } from 'react'

import { signInWithUtopiaId } from '@/lib/auth-client'

function SignIn() {
  const failed = useSearchParams().get('error')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | undefined>(failed ? 'Utopia ID did not sign you in. You can try again.' : undefined)
  return (
    <div className="sheet">
      <h1>Sign in</h1>
      <p className="lede">Show your Citizen Card to Utopia ID, and it tells us who you are.</p>
      <p>We receive your name and citizen number. The number is how we make sure that your result goes to your wallet and not to someone else’s.</p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="actions">
        <button
          className="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            const problem = await signInWithUtopiaId()
            if (problem) {
              setError(problem)
              setBusy(false)
            }
          }}
        >
          Sign in with Utopia ID
        </button>
      </div>
    </div>
  )
}

export default function SignInPage() {
  return (
    <Suspense>
      <SignIn />
    </Suspense>
  )
}
