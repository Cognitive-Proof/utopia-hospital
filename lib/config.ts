// Everything the hospital is told from outside, read once at startup. In production every setting is required and the
// fakes cannot be turned on; see assertFakesAllowed for the three things that keep them out.
import { readFileSync } from 'node:fs'

import type { PublishedKey } from '@cognitiveproof/didcomm-kit'

export type Fake = 'login' | 'verifier' | 'wallet'
const FAKE_NAMES: Fake[] = ['login', 'verifier', 'wallet']

export type Config = {
  production: boolean
  port: number
  publicUrl: string
  mongoUri: string
  authSecret: string
  walletKey: string
  adminToken?: string
  utopiaId: { issuer: string; clientId: string; clientSecret?: string }
  verifierUrl: string
  /** The P-256 issuer key and its certificates, PEM. Without a key, development makes one and keeps it in data/. */
  issuerKeyPem?: string
  issuerCertsPem?: string
  /** Every key the hospital has had, and the next one: the DID document lists them all. */
  publishedKeys?: PublishedKey[]
  /** The issuer's DID when it isn't the did:web of publicUrl (a local run that speaks for the published hospital). */
  issuerDid?: string
  resultDelaySeconds: number
  fakes: Set<Fake>
}

const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]'])
export const isLocalUrl = (url: string) => LOCAL.has(new URL(url).hostname)

/**
 * Fakes are for a developer's machine. They are refused when NODE_ENV is production, refused unless the site's own
 * address is this machine, and their code (fakes/) is not in the Docker image.
 */
export function assertFakesAllowed(env: { production: boolean; publicUrl: string }) {
  if (env.production) throw new Error('FAKES cannot be used with NODE_ENV=production')
  if (!isLocalUrl(env.publicUrl)) throw new Error(`FAKES cannot be used at ${env.publicUrl}: only on localhost`)
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const production = env.NODE_ENV === 'production'
  const setting = (name: string, development: string, minLength = 1) => {
    const value = env[name]
    if (value) {
      if (production && value.length < minLength) throw new Error(`${name} must be at least ${minLength} characters`)
      return value
    }
    if (production) throw new Error(`set ${name}`)
    return development
  }
  const origin = (value: string) => value.replace(/\/$/, '')

  const port = Number(env.PORT ?? 4103)
  const publicUrl = origin(setting('PUBLIC_URL', `http://localhost:${port}`))
  if (production && !publicUrl.startsWith('https://') && !isLocalUrl(publicUrl)) throw new Error('PUBLIC_URL must be https')

  const fakes = new Set<Fake>()
  for (const name of (env.FAKES ?? '').split(',').map((s) => s.trim()).filter(Boolean)) {
    if (!FAKE_NAMES.includes(name as Fake)) throw new Error(`unknown fake "${name}" (${FAKE_NAMES.join(', ')})`)
    fakes.add(name as Fake)
  }
  if (fakes.size) assertFakesAllowed({ production, publicUrl })

  const adminToken = env.ADMIN_TOKEN || undefined
  if (production && !adminToken) throw new Error('set ADMIN_TOKEN')
  if (adminToken && adminToken.length < 24) throw new Error('ADMIN_TOKEN must be at least 24 characters')

  const delay = Number(env.RESULT_DELAY_SECONDS ?? 24)
  if (!Number.isFinite(delay) || delay < 0 || delay > 600) throw new Error('RESULT_DELAY_SECONDS must be 0 to 600')

  const pem = (name: string) => (env[name] ? readFileSync(env[name]!, 'utf8') : undefined)
  const issuerKeyPem = pem('ISSUER_KEY')
  if (production && !issuerKeyPem) throw new Error('set ISSUER_KEY')

  const issuerDid = env.ISSUER_DID || undefined
  if (issuerDid && !/^did:web:[^:/]+$/.test(issuerDid)) throw new Error('ISSUER_DID must be a did:web of a host, with no path')

  return {
    production,
    port,
    publicUrl,
    mongoUri: setting('MONGODB_URI', 'mongodb://127.0.0.1:27103/hospital'),
    authSecret: setting('BETTER_AUTH_SECRET', 'hospital-development-secret-not-for-production', 32),
    walletKey: setting('WALLET_KEY', 'hospital-development-wallet-key', 16),
    adminToken,
    utopiaId: {
      issuer: fakes.has('login') ? `${publicUrl}/fakes/utopia-id` : origin(setting('UTOPIA_ID_ISSUER', 'http://localhost:4102')),
      clientId: env.UTOPIA_ID_CLIENT_ID ?? 'utopia-hospital',
      clientSecret: fakes.has('login') ? undefined : env.UTOPIA_ID_CLIENT_SECRET || undefined,
    },
    verifierUrl: origin(setting('VERIFIER_URL', 'http://localhost:4105')),
    issuerKeyPem,
    issuerCertsPem: pem('ISSUER_CERTS'),
    publishedKeys: env.PUBLISHED_KEYS ? JSON.parse(env.PUBLISHED_KEYS).keys : undefined,
    issuerDid,
    resultDelaySeconds: delay,
    fakes,
  }
}
