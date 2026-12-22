'use client'

import { createAuthClient } from 'better-auth/react'

// Same origin: Better Auth is served at /api/auth by lib/app.ts
export const authClient = createAuthClient()
export const { useSession, signOut } = authClient

/** Off to Utopia ID, and back to `callbackURL`. Returns a message if it can't start. */
export async function signInWithUtopiaId(callbackURL = '/results'): Promise<string | undefined> {
  const { error } = await authClient.signIn.social({ provider: 'utopia-id', callbackURL, errorCallbackURL: '/sign-in' })
  return error ? 'Utopia ID is not answering. Please try again in a moment.' : undefined
}
