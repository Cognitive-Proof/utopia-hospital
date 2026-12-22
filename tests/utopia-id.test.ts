// Nothing fake: the patient signs in with the REAL Utopia ID by showing a Citizen Card from the REAL headless wallet,
// then collects a result with the same card. (The Citizenship Office is still world.ts's stand-in.)
// Needs a built Utopia ID: `npx next build` in ../utopia-id, or in a copy named by UTOPIA_ID_DIR. Skipped without one.
import { type ChildProcess, spawn } from 'node:child_process'
import { generateKeyPairSync, randomBytes } from 'node:crypto'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { MongoClient } from 'mongodb'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'

import { httpVerifier } from '../lib/verifier'
import { openKitWallet } from '../lib/wallet/kit'
import { freePort, type Hospital, MONGODB_URI, newBrowser, newDbName, startHospital } from './helpers'
import { HOSPITAL, missing, startUtopia, type Utopia } from './world'

const UTOPIA_ID = path.resolve(process.env.UTOPIA_ID_DIR ?? path.resolve(import.meta.dirname, '../../utopia-id'))
const absent = [...missing, ...(existsSync(path.join(UTOPIA_ID, '.next/BUILD_ID')) ? [] : [`a built Utopia ID in ${UTOPIA_ID}`])]
if (absent.length) console.warn(`Skipping the test with the real Utopia ID: missing ${absent.join(', ')}`)

const secret = () => randomBytes(32).toString('hex')
const ADA = { citizen_number: 'UT-31415926', given_name: 'Ada', family_name: 'Starling' }

describe.skipIf(absent.length)('with the real Utopia ID', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'hospital-id-'))
  const idDb = newDbName('utopia-id')
  let utopia: Utopia
  let hospital: Hospital
  let utopiaId: ChildProcess
  let idUrl: string
  let output = ''

  beforeAll(async () => {
    utopia = await startUtopia()
    const [idPort, port] = [await freePort(), await freePort()]
    idUrl = `http://localhost:${idPort}`
    const clientSecret = secret()
    const jwk = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' })
    writeFileSync(path.join(dir, 'keys.json'), JSON.stringify({ keys: [{ ...jwk, kid: 'test', alg: 'ES256', use: 'sig' }] }), { mode: 0o600 })
    // As in utopia-id/config/clients.json, but here
    writeFileSync(
      path.join(dir, 'clients.json'),
      JSON.stringify({ clients: [{ id: 'utopia-hospital', name: 'Utopia Hospital', redirectUris: [`http://localhost:${port}/api/auth/callback/utopia-id`], scopes: ['openid', 'profile', 'citizen_number'] }] }),
    )
    utopiaId = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
      cwd: UTOPIA_ID,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        NODE_ENV: 'test',
        PORT: String(idPort),
        PUBLIC_URL: idUrl,
        MONGODB_URI: `${MONGODB_URI}/${idDb}`,
        COOKIE_KEYS: secret(),
        SUBJECT_SECRET: secret(),
        WALLET_KEY: secret(),
        SIGNING_KEYS_FILE: path.join(dir, 'keys.json'),
        CLIENTS_FILE: path.join(dir, 'clients.json'),
        CLIENT_SECRET_UTOPIA_HOSPITAL: clientSecret,
        VERIFIER_URL: utopia.verifierUrl,
      },
    })
    for (const stream of [utopiaId.stdout!, utopiaId.stderr!]) stream.on('data', (data) => (output += data))
    await vi.waitFor(
      async () => {
        if (utopiaId.exitCode !== null) throw new Error(`Utopia ID stopped: ${output}`)
        expect((await fetch(`${idUrl}/health`)).ok).toBe(true)
      },
      { timeout: 40_000, interval: 200 },
    )
    hospital = await startHospital({
      dbName: newDbName('id'),
      port,
      env: { FAKES: '', UTOPIA_ID_ISSUER: idUrl, UTOPIA_ID_CLIENT_SECRET: clientSecret },
      verifier: httpVerifier(utopia.verifierUrl),
      openWallet: openKitWallet,
      config: { issuerKeyPem: utopia.hospitalIdentity.privateKeyPem, issuerCertsPem: utopia.hospitalIdentity.certificatesPem, issuerDid: HOSPITAL },
    })
    utopia.hospitalAt(hospital.url)
  })
  afterAll(async () => {
    await hospital?.stop(true)
    if (utopiaId && utopiaId.exitCode === null) await new Promise((resolve) => (utopiaId.once('exit', resolve), utopiaId.kill()))
    await utopia?.stop()
    const mongo = await new MongoClient(MONGODB_URI).connect()
    await mongo.db(idDb).dropDatabase()
    await mongo.close()
    rmSync(dir, { recursive: true, force: true })
  })

  test('sign in with a card, order, and collect with the same card', async () => {
    const wallet = await utopia.wallet('ada')
    await utopia.issueCard(wallet, ADA)

    const patient = newBrowser(hospital.url)
    const atUtopiaId = newBrowser(idUrl)
    const { url } = await patient.json('/api/auth/sign-in/social', { method: 'POST', body: JSON.stringify({ provider: 'utopia-id', callbackURL: '/results' }) })
    const login = (await atUtopiaId.send(url)).headers.get('location')!
    const { invitationUrl } = await atUtopiaId.json(`${login}/state`)
    const { connectionId } = await wallet.connect(invitationUrl)
    expect(await wallet.next({ connectionId, timeoutMs: 30_000 })).toMatchObject({ type: 'presented' })
    const { location } = await vi.waitFor(() => atUtopiaId.json(`${login}/complete`, { method: 'POST' }), { timeout: 20_000, interval: 300 })
    const back = await atUtopiaId.send(location)
    const done = await patient.send(back.headers.get('location')!)
    expect(done.headers.get('location')).toMatch(/\/results$/)

    const { user } = await patient.json('/api/auth/get-session')
    expect(user).toMatchObject({ name: 'Ada Starling', citizenNumber: ADA.citizen_number, email: expect.stringMatching(/@id\.utopia-world\.dev$/), emailVerified: false })

    const order = await patient.order('core-temperature')
    const invitation = (await patient.toWallet(order.id)).delivery!.invitationUrl!
    const collecting = await wallet.connect(invitation)
    await wallet.next({ connectionId: collecting.connectionId, timeoutMs: 30_000 })
    expect((await patient.settled(order.id)).delivery).toMatchObject({ state: 'issued' })
    const held = (await wallet.credentials()).map((c) => c.credential.credentialSubject as Record<string, unknown>)
    expect(held).toContainEqual(expect.objectContaining({ test_code: 'core-temperature', low: 11.8, high: 46.5, finding: 'Human' }))
  })
})
