'use client'

import { useRouter } from 'next/navigation'
import { useEffect } from 'react'

import { useSession } from './auth-client'

/** The signed-in session; sends anyone signed out to /sign-in. */
export function useRequireSession() {
  const { data, isPending } = useSession()
  const router = useRouter()
  useEffect(() => {
    if (!isPending && !data) router.replace('/sign-in')
  }, [isPending, data, router])
  return data
}
