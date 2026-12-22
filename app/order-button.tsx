'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'

import { signInWithUtopiaId, useSession } from '@/lib/auth-client'

export function OrderButton({ code, name }: { code: string; name: string }) {
  const { data: session, isPending } = useSession()
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  async function order() {
    setBusy(true)
    setError(undefined)
    if (!session) {
      const problem = await signInWithUtopiaId(`/tests/${code}`)
      if (problem) {
        setError(problem)
        setBusy(false)
      }
      return
    }
    const response = await fetch('/api/orders', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ test: code }) }).catch(() => undefined)
    const body = await response?.json().catch(() => undefined)
    if (response?.ok) return router.push(`/results/${body.id}`)
    setError(body?.error ?? 'The hospital did not answer. Please try again.')
    setBusy(false)
  }

  return (
    <div>
      <button className="button" onClick={order} disabled={busy || isPending} aria-label={session ? `Order test: ${name}` : `Sign in to order: ${name}`}>
        {session || isPending ? 'Order test' : 'Sign in to order'}
      </button>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
