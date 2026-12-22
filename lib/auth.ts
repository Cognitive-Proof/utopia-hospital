// Better Auth, with one way in: Utopia ID, through the generic OAuth plugin. No passwords, no sign-up form.
//
// The Citizen Card has no email and Better Auth needs one, so each patient gets <sub>@id.utopia-world.dev, marked
// unverified. Nothing is ever sent to it. The citizen number decides whose Citizen Card may collect a result, so it may
// only come from the ID token. Better Auth lets a provider fill a field only if it is open to input, so the one route
// where a patient could then type a number, /update-user, is off (and there is no sign-up by email).
import { betterAuth } from 'better-auth'
import { mongodbAdapter } from 'better-auth/adapters/mongodb'
import { genericOAuth } from 'better-auth/plugins/generic-oauth'
import type { Db } from 'mongodb'

import type { Config } from './config'

export const PROVIDER_ID = 'utopia-id'
export const SCOPES = ['openid', 'profile', 'citizen_number']
export const CITIZEN_NUMBER = /^UT-\d{8}$/

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')

/** Utopia ID's claims → a hospital patient. */
export function patientFrom(profile: Record<string, unknown>) {
  const sub = text(profile.sub)
  const citizenNumber = text(profile.citizen_number)
  if (!sub) throw new Error('Utopia ID sent no subject')
  if (!CITIZEN_NUMBER.test(citizenNumber)) throw new Error('Utopia ID sent no citizen number')
  return {
    name: [text(profile.given_name), text(profile.family_name)].filter(Boolean).join(' ') || 'Citizen',
    email: `${sub}@id.utopia-world.dev`,
    emailVerified: false,
    citizenNumber,
  }
}

export function createAuth(config: Config, db: Db) {
  const { issuer, clientId, clientSecret } = config.utopiaId
  return betterAuth({
    appName: 'Utopia Hospital',
    baseURL: config.publicUrl,
    secret: config.authSecret,
    trustedOrigins: [config.publicUrl],
    // No client: Firestore's MongoDB compatibility, and a standalone MongoDB, have no transactions
    database: mongodbAdapter(db),
    emailAndPassword: { enabled: false },
    // Browsers share localhost's cookies between ports, and the other Utopia apps use Better Auth too
    advanced: { cookiePrefix: 'utopia-hospital' },
    user: { additionalFields: { citizenNumber: { type: 'string', required: true, input: true } } },
    disabledPaths: ['/update-user'],
    account: { accountLinking: { enabled: false } },
    plugins: [
      genericOAuth({
        config: [
          {
            providerId: PROVIDER_ID,
            name: 'Utopia ID',
            discoveryUrl: `${issuer}/.well-known/openid-configuration`,
            requireIdTokenVerification: true,
            clientId,
            ...(clientSecret ? { clientSecret } : { tokenEndpointAuth: { method: 'none' as const } }),
            scopes: SCOPES,
            pkce: true,
            overrideUserInfo: true,
            mapProfileToUser: (profile) => patientFrom(profile),
          },
        ],
      }),
    ],
  })
}
export type Auth = ReturnType<typeof createAuth>
