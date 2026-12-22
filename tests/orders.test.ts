// The hospital over HTTP with the FAKE login, verifier and wallet. tests/real.test.ts does the same with the real ones.
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'

import { fakeVerifier } from '../fakes'
import type { VerificationReport, Verifier } from '../lib/verifier'
import { type Browser, type Hospital, newBrowser, newDbName, staff, startHospital } from './helpers'

const ADA = 'UT-00000001'
const RAPHAEL = 'UT-00000002'
const dbName = newDbName('orders')
const real = fakeVerifier().verifyPresentation
const verify = vi.fn<Verifier['verifyPresentation']>()
const verifier: Verifier = { verifyPresentation: verify }
let hospital: Hospital
let ada: Browser

beforeAll(async () => {
  hospital = await startHospital({ dbName, verifier })
  ada = newBrowser(hospital.url)
  verify.mockImplementation(real)
  await ada.signIn('fake-ada')
})
beforeEach(() => void verify.mockReset().mockImplementation(real))
afterAll(() => hospital?.stop(true))

const answer = (invitationUrl: string | null, what: string) => fetch(`${invitationUrl}/answer?do=${what}`)
async function collect(what: string, browser = ada) {
  const order = await browser.order()
  const { delivery } = await browser.toWallet(order.id)
  await answer(delivery!.invitationUrl, what)
  return browser.settled(order.id)
}
const revokedIndexes = async () => ((await fetch(`${hospital.url}/status/1`).then((r) => r.json())) as { revoked: number[] }).revoked
const issuedRow = async (id: string) => ((await staff(hospital, '').then((r) => r.json())) as any[]).find((r) => r.orderId === id)

test('order, wait, result, wallet', async () => {
  const order = await ada.order('blood-ph')
  expect(order).toMatchObject({ code: 'blood-ph', ready: true, test: { low: { value: 6.33 }, high: { value: 7.91 } } })
  const waiting = await ada.toWallet(order.id)
  expect(waiting.delivery).toMatchObject({ state: 'awaiting_card' })
  await answer(waiting.delivery!.invitationUrl, ADA)
  expect((await ada.settled(order.id)).delivery).toMatchObject({ state: 'issued', invitationUrl: null })
  const offer = (await hospital.db.collection('fake_exchanges').findOne({ kind: 'offer', 'credential.credentialSubject.test_code': 'blood-ph' }))!
  expect(offer.credential.credentialSubject).toMatchObject({ low: 6.33, high: 7.91, finding: 'Human', test_data: true })
  await expect(ada.toWallet(order.id)).rejects.toThrow('already in your wallet')
  // The number was for the comparison only
  expect(JSON.stringify(await hospital.db.collection('orders').find().toArray())).not.toContain(ADA)
})

test('the wait is real: no result and no credential before its time', async () => {
  const slow = await startHospital({ dbName: newDbName('slow'), env: { RESULT_DELAY_SECONDS: '60' } })
  try {
    const patient = newBrowser(slow.url)
    await patient.signIn('fake-ada')
    const order = await patient.order()
    expect(order).toMatchObject({ ready: false, test: null })
    await expect(patient.toWallet(order.id)).rejects.toThrow('not ready')
  } finally {
    await slow.stop(true)
  }
})

test('somebody else’s Citizen Card is refused, and nothing is issued', async () => {
  const order = await collect(RAPHAEL)
  expect(order.delivery).toMatchObject({ state: 'refused', reason: 'card_of_someone_else' })
  expect(await issuedRow(order.id)).toBeUndefined()
})

test('a card that does not verify is refused, and the right one still works afterwards', async () => {
  const order = await collect('invalid')
  expect(order.delivery).toMatchObject({ state: 'refused', reason: 'card_not_verified' })
  expect(await issuedRow(order.id)).toBeUndefined()
  await answer((await ada.toWallet(order.id)).delivery!.invitationUrl, ADA)
  expect((await ada.settled(order.id)).delivery).toMatchObject({ state: 'issued' })
})

test('anything but a plain `verified: true` about one Citizen Card of this holder is a refusal', async () => {
  const changes: ((r: any) => unknown)[] = [
    (r) => (r.verified = 'true'),
    (r) => delete r.verified,
    (r) => (r.holder = 'did:key:z6MkSomebodyElse'),
    (r) => delete r.holder,
    (r) => (r.credentials = []),
    (r) => delete r.credentials,
    (r) => r.credentials.push(r.credentials[0]),
    (r) => (r.credentials[0].credentialType = 'https://hospital.utopia-world.dev/credentials/LabResult/v1'),
    (r) => (r.credentials[0].disclosed = null),
    (r) => (r.credentials[0].disclosed = { citizen_number: [ADA] }),
  ]
  for (const change of changes) {
    verify.mockImplementationOnce(async (request) => {
      const report = structuredClone(await real(request)) as VerificationReport
      change(report)
      return report
    })
    expect((await collect(ADA)).delivery, String(change)).toMatchObject({ state: 'refused', reason: 'card_not_verified' })
  }
})

test('declined, and a verifier that cannot be reached', async () => {
  expect((await collect('decline')).delivery).toMatchObject({ state: 'declined', reason: 'card_declined' })
  vi.spyOn(console, 'error').mockImplementationOnce(() => undefined)
  verify.mockRejectedValueOnce(new Error('ECONNREFUSED'))
  expect((await collect(ADA)).delivery).toMatchObject({ state: 'failed', reason: 'verifier_unavailable' })
})

test('the verifier is asked about this challenge, this hospital and a Citizen Card', async () => {
  await collect(ADA)
  expect(verify).toHaveBeenCalledOnce()
  expect(verify.mock.calls[0]![0]).toMatchObject({
    domain: new URL(hospital.url).host,
    challenge: expect.stringMatching(/.{16,}/),
    expectedTypes: ['https://citizens.utopia-world.dev/credentials/CitizenCard/v1'],
  })
})

test('an older invitation counts for nothing once there is a new one', async () => {
  const order = await ada.order()
  const first = await ada.toWallet(order.id)
  const second = await ada.toWallet(order.id)
  await answer(first.delivery!.invitationUrl, ADA)
  expect((await ada.get(order.id)).delivery).toMatchObject({ state: 'awaiting_card' })
  expect(verify).not.toHaveBeenCalled()
  await answer(second.delivery!.invitationUrl, ADA)
  expect((await ada.settled(order.id)).delivery).toMatchObject({ state: 'issued' })
})

test('restart mid-exchange: between the invitation and the answer', async () => {
  const name = newDbName('restart')
  const before = await startHospital({ dbName: name })
  const patient = newBrowser(before.url)
  await patient.signIn('fake-ada')
  const order = await patient.order()
  const { delivery } = await patient.toWallet(order.id)
  await before.stop()
  const after = await startHospital({ dbName: name, port: before.port })
  try {
    await answer(delivery!.invitationUrl, ADA)
    expect((await patient.settled(order.id)).delivery).toMatchObject({ state: 'issued' })
  } finally {
    await after.stop(true)
  }
})

test('restart mid-exchange: cut off while the card was being checked, then reported again', async () => {
  const presented: any[] = []
  const name = newDbName('cut-off')
  let handlers: any
  const { openFakeWallet } = await import('../fakes')
  const hung: Verifier = { verifyPresentation: () => new Promise(() => undefined) }
  const spy: typeof openFakeWallet = (deps) => {
    handlers = { ...deps.handlers, onCard: async (result: any) => (presented.push(result), deps.handlers.onCard(result)) }
    return openFakeWallet({ ...deps, handlers })
  }
  const before = await startHospital({ dbName: name, verifier: hung, openWallet: spy })
  const patient = newBrowser(before.url)
  await patient.signIn('fake-ada')
  const order = await patient.order()
  void answer((await patient.toWallet(order.id)).delivery!.invitationUrl, ADA).catch(() => undefined)
  await vi.waitFor(async () => expect((await patient.get(order.id)).delivery!.state).toBe('checking'))
  await before.stop()

  const after = await startHospital({ dbName: name, port: before.port, openWallet: spy })
  try {
    // Too soon: another instance may still be on it
    await handlers.onCard(presented[0])
    expect((await patient.get(order.id)).delivery!.state).toBe('checking')
    // The kit reports again after its lease has run out
    await after.db.collection('orders').updateOne({ _id: order.id as never }, { $set: { 'delivery.updatedAt': new Date(Date.now() - 55_000) } })
    await handlers.onCard(presented[0])
    expect((await patient.settled(order.id)).delivery).toMatchObject({ state: 'issued' })
    // And once more, for luck: a presentation is used once
    await handlers.onCard(presented[0])
    expect(await after.db.collection('fake_exchanges').countDocuments({ kind: 'offer' })).toBe(1)
  } finally {
    await after.stop(true)
  }
})

test('staff revoke a result, and the list says so', async () => {
  const order = await collect(ADA)
  const row = await issuedRow(order.id)
  expect(row).toMatchObject({ state: 'issued', revokedAt: null, statusIndexes: [expect.any(Number)] })
  expect(JSON.stringify(row)).not.toMatch(/UT-|did:key|userId/)
  expect(await revokedIndexes()).not.toContain(row.statusIndexes[0])
  for (let i = 0; i < 2; i++) expect((await staff(hospital, `/${order.id}/revoke`, { method: 'POST' })).status).toBe(200)
  expect(await revokedIndexes()).toContain(row.statusIndexes[0])
  expect(await ada.get(order.id)).toMatchObject({ revoked: true })
  await expect(ada.toWallet(order.id)).rejects.toThrow('revoked')
})

test('staff only', async () => {
  const order = await collect(ADA)
  for (const token of ['', 'wrong', 'test-admin-token-012345678']) {
    expect((await staff(hospital, '', {}, token)).status).toBe(401)
    expect((await staff(hospital, `/${order.id}/revoke`, { method: 'POST' }, token)).status).toBe(401)
  }
  expect((await ada.send(`/api/admin/results/${order.id}/revoke`, { method: 'POST' })).status).toBe(401)
  expect(await ada.get(order.id)).toMatchObject({ revoked: false })
  expect((await staff(hospital, '/nothing/revoke', { method: 'POST' })).status).toBe(404)
})

test('patients only see their own results, and nobody sees any signed out', async () => {
  const order = await ada.order()
  const raphael = newBrowser(hospital.url)
  await expect(raphael.get(order.id)).rejects.toMatchObject({ status: 401 })
  await expect(raphael.order()).rejects.toMatchObject({ status: 401 })
  await raphael.signIn('fake-raphael')
  await expect(raphael.get(order.id)).rejects.toMatchObject({ status: 404 })
  await expect(raphael.toWallet(order.id)).rejects.toMatchObject({ status: 404 })
  expect(await raphael.json('/api/orders')).toEqual([])
})

test('a patient cannot change their citizen number, or sign up without Utopia ID', async () => {
  for (const path of ['/api/auth/update-user', '/api/auth/update-user/', '/api/auth//update-user']) {
    expect((await ada.send(path, { method: 'POST', body: JSON.stringify({ citizenNumber: RAPHAEL }) })).ok, path).toBe(false)
  }
  expect((await ada.json('/api/auth/get-session')).user.citizenNumber).toBe(ADA)
  const signUp = await newBrowser(hospital.url).send('/api/auth/sign-up/email', { method: 'POST', body: JSON.stringify({ email: 'a@b.example', password: 'password1234', name: 'A', citizenNumber: ADA }) })
  expect(signUp.ok).toBe(false)
})

test('no health data is taken: only the name of a test', async () => {
  for (const test of [null, 37, 'phrenology', { $ne: null }]) await expect(ada.order(test as never)).rejects.toMatchObject({ status: 400 })
  const order = await ada.json('/api/orders', { method: 'POST', body: JSON.stringify({ test: 'heart-rate', reading: 72 }) })
  expect(JSON.stringify(await hospital.db.collection('orders').findOne({ _id: order.id }))).not.toContain('"reading"')
})

test('what an issuer publishes', async () => {
  const get = (path: string) => fetch(hospital.url + path)
  expect(await get('/health').then((r) => r.text())).toBe('ok')
  const context = await get('/contexts/LabResult/v1.jsonld')
  expect(context.headers.get('content-type')).toContain('application/ld+json')
  expect(context.headers.get('access-control-allow-origin')).toBe('*')
  expect(((await context.json()) as any)['@context']['@protected']).toBe(true)
  for (const shape of ['v1-full', 'v1-presentation']) {
    const response = await get(`/shapes/LabResult/${shape}.ttl`)
    expect(response.headers.get('content-type')).toContain('text/turtle')
    expect(await response.text()).toContain('LabResultShape')
  }
})
