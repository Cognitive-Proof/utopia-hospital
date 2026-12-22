// Utopia, on this machine, with real cryptography: the real verifying service and the real health registry (from the
// sibling repositories), a throwaway certificate authority, and two stand-ins: a Citizenship Office built on the same
// DIDComm kit, issuing in the real one's published context, and its registry (the health registry's code, another config).
//
// Everybody uses their published names (did:web:hospital.utopia-world.dev, …). The verifier fetches those over https,
// so it is handed a fetch that maps the two hosts to the local ports; the wallets have the kit's `hosts` for that.
import { type ChildProcess, spawn } from 'node:child_process'
import { createHash, webcrypto } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { createAgent, createStatusList } from '@utopia/didcomm-kit'
import { createWallet, type Wallet, type WalletOptions } from '@utopia/didcomm-kit/wallet'
import express from 'express'
import { MongoClient } from 'mongodb'

import { CITIZEN_CARD_TYPE, LAB_RESULT, vocabFile } from '../lib/credential'
import { listen, MONGODB_URI, newDbName } from './helpers'

type Json = Record<string, any>

const SIBLINGS = process.env.SIBLINGS_DIR ?? path.resolve(import.meta.dirname, '../..')
const VERIFIER = path.join(SIBLINGS, 'credential-verifying-service-v2')
const REGISTRY = path.join(SIBLINGS, 'health-registry-trqp')
const CARD_VOCAB = path.join(SIBLINGS, 'utopia-citizenship/vocab')
const CARD_CONTEXT_FILE = path.join(CARD_VOCAB, 'CitizenCard-v1.jsonld')
const CARD_SHAPE_FILE = path.join(CARD_VOCAB, 'CitizenCard-v1-presentation.ttl')
/** What is missing for these tests, if anything. */
export const missing = [path.join(VERIFIER, 'src/presentation.ts'), path.join(VERIFIER, 'node_modules'), path.join(REGISTRY, 'node_modules'), CARD_CONTEXT_FILE, CARD_SHAPE_FILE].filter((f) => !existsSync(f))

export const HOSPITAL = 'did:web:hospital.utopia-world.dev'
const CITIZENS = 'did:web:citizens.utopia-world.dev'
const CITIZENSHIP_AUTHORITY = 'did:web:citizenship-registry.utopia-world.dev'
const HEALTH_AUTHORITY = 'did:web:health-registry.utopia-world.dev'
const CARD_CONTEXT = 'https://citizens.utopia-world.dev/contexts/CitizenCard/v1.jsonld'
const V2 = 'https://www.w3.org/ns/credentials/v2'
const V2_FILE = path.join(VERIFIER, 'config/contexts/credentials-v2.jsonld')
const sha256 = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex')
const seconds = (date: Date) => date.toISOString().replace(/\.\d+/, '')

async function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const server = createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address() as { port: number }
      server.close(() => resolve(port))
    })
  })
}

async function startRegistry(config?: Json): Promise<{ url: string; child: ChildProcess }> {
  const port = await freePort()
  const { MONGO_URI: _uri, ...env } = process.env
  const child = spawn(process.execPath, ['--import', 'tsx', 'src/server.ts'], {
    cwd: REGISTRY,
    env: { ...env, HOST: '127.0.0.1', PORT: String(port), ADMIN_TOKEN: 'test-admin-token-0123456789', ...(config ? { REGISTRY_CONFIG_JSON: JSON.stringify(config) } : {}) },
    stdio: 'ignore',
  })
  const url = `http://127.0.0.1:${port}`
  for (let i = 0; i < 150; i++) {
    if (await fetch(`${url}/health`).then((r) => r.ok, () => false)) return { url, child }
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  child.kill()
  throw new Error('the registry did not start')
}

export async function startUtopia() {
  const pki = await import(path.join(VERIFIER, 'scripts/pki.ts'))
  const { loadConfig } = await import(path.join(VERIFIER, 'src/config.ts'))
  const { CredentialVerifier } = await import(path.join(VERIFIER, 'src/pipeline.ts'))
  const { createApp } = await import(path.join(VERIFIER, 'src/http.ts'))
  const dir = mkdtempSync(path.join(tmpdir(), 'hospital-real-'))

  // ---- Keys and certificates, made for this run ----
  const root = await pki.makeRoot('CN=Throwaway Utopia Root')
  async function identity(name: string, sanUri: string) {
    const keys = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
    const leaf = await pki.makeLeaf(`CN=${name}`, root, { keys, sanUri })
    const der = Buffer.from(await webcrypto.subtle.exportKey('pkcs8', keys.privateKey)).toString('base64')
    return {
      privateKeyPem: `-----BEGIN PRIVATE KEY-----\n${der.match(/.{1,64}/g)!.join('\n')}\n-----END PRIVATE KEY-----\n`,
      certificatesPem: `${leaf.cert.toString('pem')}\n${root.cert.toString('pem')}\n`,
    }
  }
  const hospitalIdentity = await identity('Utopia Hospital', 'https://hospital.utopia-world.dev')
  const citizensIdentity = await identity('Utopia Citizenship Office', 'https://citizens.utopia-world.dev')

  // ---- The registries ----
  const grant = { authority_id: CITIZENSHIP_AUTHORITY, action: 'issue', resource: CITIZEN_CARD_TYPE }
  const [health, citizenship] = await Promise.all([
    startRegistry(),
    startRegistry({ name: 'Stand-in citizenship registry', authority_id: CITIZENSHIP_AUTHORITY, requestable: [grant], grants: [{ entity_id: CITIZENS, ...grant }] }),
  ])

  // Credentials are dated in whole seconds, and one dated before its issuer's grant is not authorized: start in the
  // first second after the grants
  await new Promise((resolve) => setTimeout(resolve, 1000 - (Date.now() % 1000)))

  // ---- The stand-in Citizenship Office ----
  const mongo = await new MongoClient(MONGODB_URI).connect()
  const db = mongo.db(newDbName('citizens'))
  const app = express()
  const server = await listen(app)
  const cardContext = JSON.parse(readFileSync(CARD_CONTEXT_FILE, 'utf8'))
  app.get('/contexts/CitizenCard/v1.jsonld', (_req, res) => void res.json(cardContext))
  const citizens = await createAgent({
    app,
    publicUrl: `http://localhost:${server.port}`,
    db,
    walletKey: 'stand-in-citizenship-office',
    label: 'Stand-in Citizenship Office',
    contexts: { [CARD_CONTEXT]: cardContext },
    issuer: { ...citizensIdentity, did: CITIZENS },
    onState: { card: () => undefined },
  })
  const cards = createStatusList({ db, issuer: CITIZENS, url: 'https://citizens.utopia-world.dev/status/1', sign: (credential) => citizens.sign(credential) })
  app.get('/status/1', async (_req, res) => void res.json(await cards.credential()))

  // ---- The verifier ----
  const hosts: Record<string, string> = { 'citizens.utopia-world.dev': `http://localhost:${server.port}` }
  writeFileSync(path.join(dir, 'root.pem'), root.cert.toString('pem'))
  mkdirSync(path.join(dir, 'entries'))
  // JSON is YAML
  writeFileSync(path.join(dir, 'entries/root.yaml'), JSON.stringify({ name: 'Throwaway', services: [{ cert: 'root.pem', status_history: [{ status: 'trusted', since: '2025-01-01T00:00:00Z' }] }] }))
  // The hospital's files as they are now, not as somebody pinned them
  for (const file of ['LabResult-v1.jsonld', 'LabResult-v1-presentation.ttl']) cpSync(vocabFile(file), path.join(dir, file))
  const pinned = (file: string) => ({ file, sha256: sha256(file) })
  const type = (id: string, name: string, authority: string, vcType: string, vocab: string, context: string, contextFile: string, shapeFile: string, shape: string) => ({
    id,
    name,
    authority,
    vcType,
    typeIri: `${vocab}${vcType}`,
    context: { url: context, ...pinned(contextFile) },
    shape: { ...pinned(shapeFile), shapeIri: `${vocab}${shape}` },
    trqp: { action: 'issue', resource: id },
    requireStatus: true,
  })
  writeFileSync(
    path.join(dir, 'verifier.yaml'),
    JSON.stringify({
      trqp: {
        registries: [
          { authority: HEALTH_AUTHORITY, endpoint: health.url },
          { authority: CITIZENSHIP_AUTHORITY, endpoint: citizenship.url },
        ],
      },
      trustList: { mode: 'mock', mock: { entries: path.join(dir, 'entries'), baseDir: dir } },
      proof: { acceptedProofTypes: ['DataIntegrityProof'], acceptedCryptosuites: ['ecdsa-sd-2023'] },
      contexts: [{ url: V2, ...pinned(V2_FILE) }],
      credentialTypes: [
        type(LAB_RESULT.typeId, 'Lab result', HEALTH_AUTHORITY, LAB_RESULT.type, 'https://hospital.utopia-world.dev/vocab/', LAB_RESULT.context, path.join(dir, 'LabResult-v1.jsonld'), path.join(dir, 'LabResult-v1-presentation.ttl'), 'LabResultShape'),
        type(CITIZEN_CARD_TYPE, 'Citizen Card', CITIZENSHIP_AUTHORITY, 'CitizenCardCredential', 'https://citizens.utopia-world.dev/vocab/', CARD_CONTEXT, CARD_CONTEXT_FILE, CARD_SHAPE_FILE, 'CitizenCardShape'),
      ],
    }),
  )
  const localFetch = (url: string | URL, init?: RequestInit) => {
    const { host, pathname, search } = new URL(url)
    if (!hosts[host]) throw new Error(`not in this Utopia: ${host}`)
    return fetch(`${hosts[host]}${pathname}${search}`, init)
  }
  const verifier = await listen(createApp(new CredentialVerifier(loadConfig(path.join(dir, 'verifier.yaml')), { fetch: localFetch })))

  const wallets: Wallet[] = []
  return {
    verifierUrl: `http://127.0.0.1:${verifier.port}`,
    hospitalIdentity,
    /** Where hospital.utopia-world.dev is, once the hospital has a port. */
    hospitalAt: (url: string) => void (hosts['hospital.utopia-world.dev'] = url),
    async wallet(name: string, options: Partial<WalletOptions> = {}) {
      const wallet = await createWallet({ dir: path.join(dir, `wallet-${name}`), hosts, onOffer: () => true, onRequest: () => true, ...options })
      wallets.push(wallet)
      return wallet
    },
    /** Puts a Citizen Card in a wallet, over DIDComm. */
    async issueCard(wallet: Wallet, claims: { citizen_number: string; given_name: string; family_name: string }) {
      const { index, entry } = await cards.allocate()
      const { invitationUrl } = await citizens.offerCredential({
        kind: 'card',
        credential: {
          '@context': [V2, CARD_CONTEXT],
          type: ['VerifiableCredential', 'CitizenCardCredential'],
          issuer: CITIZENS,
          validFrom: seconds(new Date()),
          validUntil: seconds(new Date(Date.now() + 86_400_000)),
          credentialStatus: { ...entry },
          credentialSubject: claims,
        },
      })
      const { connectionId } = await wallet.connect(invitationUrl)
      const outcome = await wallet.next({ connectionId, timeoutMs: 30_000 })
      if (outcome.type !== 'received') throw new Error(`no Citizen Card: ${JSON.stringify(outcome)}`)
      return { revoke: () => cards.revoke(index) }
    },
    async stop() {
      for (const wallet of wallets) await wallet.shutdown().catch(() => undefined)
      await citizens.shutdown()
      await Promise.all([server.close(), verifier.close()])
      health.child.kill()
      citizenship.child.kill()
      await db.dropDatabase()
      await mongo.close()
      rmSync(dir, { recursive: true, force: true })
    },
  }
}
export type Utopia = Awaited<ReturnType<typeof startUtopia>>
