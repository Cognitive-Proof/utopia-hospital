// FAKE Utopia ID: an OpenID provider that lets anybody be one of two made-up citizens, with no card and no wallet.
// It does check what a client has to get right (PKCE, single-use codes, the redirect URI, nonce).
import { createHash, randomUUID } from 'node:crypto'

import express, { Router } from 'express'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'

import { assertFakesAllowed, type Config } from '../lib/config'
import { FAKE_CITIZENS } from './people'

type Grant = { citizen: (typeof FAKE_CITIZENS)[number]; challenge: string; redirectUri: string; nonce?: string }
const escape = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)

export function fakeUtopiaId(config: Config): Router {
  assertFakesAllowed(config)
  const issuer = `${config.publicUrl}/fakes/utopia-id`
  const callback = `${config.publicUrl}/api/auth/callback/utopia-id`
  const keys = generateKeyPair('ES256')
  const codes = new Map<string, Grant>()
  const tokens = new Map<string, Grant['citizen']>()
  const router = Router()

  router.get('/.well-known/openid-configuration', (_req, res) => {
    res.json({
      issuer,
      authorization_endpoint: `${issuer}/authorize`,
      token_endpoint: `${issuer}/token`,
      userinfo_endpoint: `${issuer}/userinfo`,
      jwks_uri: `${issuer}/jwks`,
      response_types_supported: ['code'],
      subject_types_supported: ['pairwise'],
      id_token_signing_alg_values_supported: ['ES256'],
      code_challenge_methods_supported: ['S256'],
    })
  })
  router.get('/jwks', async (_req, res) => {
    res.json({ keys: [{ ...(await exportJWK((await keys).publicKey)), kid: 'fake', alg: 'ES256', use: 'sig' }] })
  })
  router.get('/authorize', (req, res) => {
    const q = req.query as Record<string, string>
    if (q.client_id !== config.utopiaId.clientId || q.redirect_uri !== callback || q.code_challenge_method !== 'S256' || !q.code_challenge) {
      res.status(400).send('FAKE Utopia ID: bad request')
      return
    }
    const as = FAKE_CITIZENS.find((c) => c.sub === q.as)
    if (as) {
      const code = randomUUID()
      codes.set(code, { citizen: as, challenge: q.code_challenge, redirectUri: callback, nonce: q.nonce })
      res.redirect(`${callback}?${new URLSearchParams({ code, state: q.state ?? '', iss: issuer })}`)
      return
    }
    const links = FAKE_CITIZENS.map((c) => `<p><a href="?${escape(new URLSearchParams({ ...q, as: c.sub }).toString())}">${c.given_name} ${c.family_name} (${c.citizen_number})</a></p>`)
    res.send(`<!doctype html><title>FAKE Utopia ID</title><body style="font:18px system-ui;max-width:32em;margin:4em auto"><h1>FAKE Utopia ID</h1><p>For development only. Nobody is checking anything. Who are you today?</p>${links.join('')}`)
  })
  router.post('/token', express.urlencoded({ extended: false }), async (req, res) => {
    const grant = codes.get(req.body.code)
    codes.delete(req.body.code)
    const challenge = createHash('sha256').update(String(req.body.code_verifier)).digest('base64url')
    if (!grant || grant.challenge !== challenge || req.body.redirect_uri !== grant.redirectUri) {
      res.status(400).json({ error: 'invalid_grant' })
      return
    }
    const { sub, ...claims } = grant.citizen
    const access = randomUUID()
    tokens.set(access, grant.citizen)
    const idToken = await new SignJWT({ ...claims, ...(grant.nonce ? { nonce: grant.nonce } : {}) })
      .setProtectedHeader({ alg: 'ES256', kid: 'fake' })
      .setIssuer(issuer)
      .setAudience(config.utopiaId.clientId)
      .setSubject(sub)
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign((await keys).privateKey)
    res.json({ access_token: access, token_type: 'Bearer', expires_in: 300, id_token: idToken })
  })
  router.get('/userinfo', (req, res) => {
    const citizen = tokens.get((req.get('authorization') ?? '').replace('Bearer ', ''))
    if (citizen) res.json(citizen)
    else res.status(401).end()
  })
  return router
}
