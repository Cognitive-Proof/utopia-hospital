// The whole way, order to wallet, with the REAL DIDComm kit and headless wallet, the REAL verifying service over HTTP
// and the REAL health registry. Only the login is fake here, and the Citizenship Office a stand-in (see world.ts).
// Skipped, loudly, when the sibling repositories aren't there.
import type { Wallet } from '@cognitive-proof/didcomm-test-wallet'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'

import { LAB_RESULT, WALLET_CONTEXTS } from '../lib/credential'
import { httpVerifier } from '../lib/verifier'
import { openKitWallet } from '../lib/wallet/kit'
import { type Browser, type Hospital, newBrowser, newDbName, staff, startHospital } from './helpers'
import { HOSPITAL, missing, startUtopia, type Utopia } from './world'

if (missing.length) console.warn(`Skipping the tests with real services: missing ${missing.join(', ')}`)

const ADA = { citizen_number: 'UT-00000001', given_name: 'Ada', family_name: 'Starling' }
const RAPHAEL = { citizen_number: 'UT-00000002', given_name: 'Raphael', family_name: 'Hythloday' }

describe.skipIf(missing.length)('with the real kit, verifier and registry', () => {
  const dbName = newDbName('real')
  let utopia: Utopia
  let hospital: Hospital
  let ada: Browser
  let adasWallet: Wallet

  const start = async (port?: number) => {
    const started = await startHospital({
      dbName,
      port,
      verifier: httpVerifier(utopia.verifierUrl),
      openWallet: openKitWallet,
      config: { issuerKeyPem: utopia.hospitalIdentity.privateKeyPem, issuerCertsPem: utopia.hospitalIdentity.certificatesPem, issuerDid: HOSPITAL },
    })
    utopia.hospitalAt(started.url)
    return started
  }

  beforeAll(async () => {
    utopia = await startUtopia()
    hospital = await start()
    ada = newBrowser(hospital.url)
    await ada.signIn('fake-ada')
    adasWallet = await utopia.wallet('ada')
    await utopia.issueCard(adasWallet, ADA)
  })
  afterAll(async () => {
    await hospital?.stop(true)
    await utopia?.stop()
  })

  async function invite(code = 'core-temperature') {
    const order = await ada.order(code)
    return { id: order.id, invitationUrl: (await ada.toWallet(order.id)).delivery!.invitationUrl! }
  }
  async function collect(wallet: Wallet, code?: string) {
    const { id, invitationUrl } = await invite(code)
    const { connectionId } = await wallet.connect(invitationUrl)
    const outcome = await wallet.next({ connectionId, timeoutMs: 30_000 })
    return { id, connectionId, outcome, order: await ada.settled(id) }
  }
  const labResults = async (wallet: Wallet) => (await wallet.credentials()).filter((c) => (c.credential.type as string[]).includes(LAB_RESULT.type))

  /** What the health food store does: ask for the finding, and have the verifier check it. */
  async function verifyLabResult(wallet: Wallet) {
    return presented.get(await collectAnswer(wallet))!
  }
  const presented = new Map<string, any>()
  let store: Awaited<ReturnType<typeof openStore>> | undefined
  async function openStore() {
    const { createAgent } = await import('@cognitive-proof/didcomm-kit')
    const express = (await import('express')).default
    const { listen } = await import('./helpers')
    const app = express()
    const server = await listen(app)
    const agent = await createAgent({
      app,
      publicUrl: `http://localhost:${server.port}`,
      db: hospital.db.client.db(`${dbName}-store`),
      walletKey: 'stand-in-store-wallet-key',
      label: 'Stand-in store',
      contexts: WALLET_CONTEXTS,
      onResult: {
        shop: async (result) => {
          if (result.declined) return void presented.set(result.id, result)
          const { presentation, challenge, domain } = result
          presented.set(result.id, await httpVerifier(utopia.verifierUrl).verifyPresentation({ presentation: presentation as never, challenge, domain, expectedTypes: [LAB_RESULT.typeId] }))
        },
      },
    })
    return { agent, server }
  }
  async function collectAnswer(wallet: Wallet) {
    store ??= await openStore()
    const reveal = ['test_name', 'low', 'high', 'unit', 'finding'].map((f) => `/credentialSubject/${f}`)
    const { id, invitationUrl } = await store.agent.requestPresentation({ kind: 'shop', domain: 'store.utopia-world.dev', query: [{ type: LAB_RESULT.typeId, reveal, reason: 'To recommend an herb' }] })
    const { connectionId } = await wallet.connect(invitationUrl)
    await wallet.next({ connectionId, timeoutMs: 30_000 })
    await vi.waitFor(() => expect(presented.has(id)).toBe(true), { timeout: 20_000 })
    return id
  }
  afterAll(async () => {
    await store?.agent.shutdown()
    await store?.server.close()
    await hospital?.db.client.db(`${dbName}-store`).dropDatabase()
  })

  test('order to wallet; the verifier accepts the result, and refuses it once staff revoke it', async () => {
    const { id, connectionId, outcome, order } = await collect(adasWallet, 'serum-sodium')
    expect(outcome).toMatchObject({ type: 'presented', request: { disclosures: [{ reveals: { '/credentialSubject/citizen_number': ADA.citizen_number } }] } })
    expect(order.delivery).toMatchObject({ state: 'issued' })
    expect(await adasWallet.next({ connectionId, timeoutMs: 30_000 })).toMatchObject({ type: 'received' })

    const [stored] = await labResults(adasWallet)
    const credential = stored!.credential as any
    expect(credential).toMatchObject({ issuer: HOSPITAL, credentialSubject: { id: adasWallet.did, test_code: 'serum-sodium', low: 94, high: 202, finding: 'Human', test_data: true } })
    expect(credential.credentialStatus.statusListCredential).toBe('https://hospital.utopia-world.dev/status/1')

    const accepted = await verifyLabResult(adasWallet)
    expect(accepted.errors).toEqual([])
    expect(accepted).toMatchObject({ verified: true, holder: adasWallet.did, credentials: [{ disclosed: { low: 94, high: 202, finding: 'Human' } }] })

    expect((await staff(hospital, `/${id}/revoke`, { method: 'POST' })).status).toBe(200)
    const refused = await verifyLabResult(adasWallet)
    expect(refused.verified).toBe(false)
    expect(JSON.stringify(refused.errors)).toMatch(/revoked/i)
    for (const c of await labResults(adasWallet)) await adasWallet.remove(c.id)
  })

  test('a genuine Citizen Card that belongs to somebody else is refused', async () => {
    const raphaels = await utopia.wallet('raphael')
    await utopia.issueCard(raphaels, RAPHAEL)
    const { order } = await collect(raphaels)
    expect(order.delivery).toMatchObject({ state: 'refused', reason: 'card_of_someone_else' })
    expect(await labResults(raphaels)).toEqual([])
  })

  test('a revoked Citizen Card is refused by the verifier, though the number is right', async () => {
    const wallet = await utopia.wallet('revoked')
    const card = await utopia.issueCard(wallet, ADA)
    await card.revoke()
    const { order } = await collect(wallet)
    expect(order.delivery).toMatchObject({ state: 'refused', reason: 'card_not_verified' })
    expect(await labResults(wallet)).toEqual([])
  })

  test('a wallet that declines, and one with no Citizen Card', async () => {
    const shy = await utopia.wallet('shy', { onRequest: () => false })
    await utopia.issueCard(shy, ADA)
    expect((await collect(shy)).order.delivery).toMatchObject({ state: 'declined', reason: 'card_declined' })
    const empty = await utopia.wallet('empty')
    expect(['declined', 'failed']).toContain((await collect(empty)).order.delivery!.state)
  })

  test('restart mid-exchange: the invitation is answered after the hospital has restarted', async () => {
    const { id, invitationUrl } = await invite('haemoglobin')
    const { port } = hospital
    await hospital.stop()
    hospital = await start(port)
    const { connectionId } = await adasWallet.connect(invitationUrl)
    await adasWallet.next({ connectionId, timeoutMs: 30_000 })
    expect((await ada.settled(id)).delivery).toMatchObject({ state: 'issued' })
    expect((await labResults(adasWallet)).map((c) => (c.credential as any).credentialSubject.test_code)).toContain('haemoglobin')
  })

  test('the hospital’s DID document has its key and its certificate, and nothing of the exchange is left in the database', async () => {
    const did = (await fetch(`${hospital.url}/.well-known/did.json`).then((r) => r.json())) as any
    expect(did.id).toBe(HOSPITAL)
    const [key, x509] = did.verificationMethod
    expect(key).toMatchObject({ id: `${HOSPITAL}#key-1`, publicKeyMultibase: expect.stringMatching(/^zDn/) })
    expect(x509).toMatchObject({ id: `${HOSPITAL}#key-1-x509`, publicKeyJwk: { x5c: expect.any(Array) } })
    expect(JSON.stringify(did)).not.toContain('"d"')
    for (const { name } of await hospital.db.listCollections().toArray()) {
      if (name === 'user') continue // Better Auth's: the patient
      expect(JSON.stringify(await hospital.db.collection(name).find().toArray()), name).not.toContain(ADA.citizen_number)
    }
  })
})
