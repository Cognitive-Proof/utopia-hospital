import { expect, test } from 'vitest'

import { CATALOGUE, FINDING, RANGE_KIND } from '../lib/catalogue'
import { bindTo, labResultCredential, shapeProblems } from '../lib/credential'

const HOLDER = 'did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK'
const status = {
  id: 'https://hospital.utopia-world.dev/status/1#5',
  type: 'BitstringStatusListEntry',
  statusPurpose: 'revocation',
  statusListIndex: '5',
  statusListCredential: 'https://hospital.utopia-world.dev/status/1',
}
const result = (test = CATALOGUE[0]!) => bindTo(labResultCredential({ issuer: 'did:web:hospital.utopia-world.dev', status, test, collectedAt: new Date() }), HOLDER) as any

test('about eight tests, each with its own code', () => {
  expect(CATALOGUE.length).toBeGreaterThanOrEqual(8)
  expect(new Set(CATALOGUE.map((t) => t.code)).size).toBe(CATALOGUE.length)
})

test.each(CATALOGUE)('$name: both ends have a source and a note, and it fits the full shape', async (entry) => {
  expect(entry.low.value).toBeLessThan(entry.high.value)
  for (const bound of [entry.low, entry.high]) {
    expect(bound.source.url).toMatch(/^https:\/\/\S+$/)
    expect(bound.source.title.length).toBeGreaterThan(10)
    expect(bound.source.publication.length).toBeGreaterThan(5)
    expect(bound.note.length).toBeGreaterThan(20)
    expect(bound.note).not.toContain('\n')
  }
  expect(entry.low.source.url).not.toBe(entry.high.source.url)
  // Never sold as anything it isn't
  expect(JSON.stringify([entry.blurb, entry.low.note, entry.high.note])).not.toMatch(/normal range|safe range|healthy range|target|should|recommended/i)
  expect(await shapeProblems(result(entry), 'full')).toEqual([])
  expect(await shapeProblems(result(entry), 'presentation')).toEqual([])
})

test('the credential says what it is, and lasts 90 days', () => {
  const credential = result()
  expect(credential.credentialSubject).toMatchObject({ range_kind: RANGE_KIND, finding: FINDING, test_data: true })
  expect(Date.parse(credential.validUntil) - Date.parse(credential.validFrom)).toBe(90 * 86_400_000)
})

test.each([
  ['a missing field', (c: any) => delete c.credentialSubject.finding],
  ['another finding', (c: any) => (c.credentialSubject.finding = 'Lizard')],
  ['a normal range', (c: any) => (c.credentialSubject.range_kind = 'normal')],
  ['not test data', (c: any) => (c.credentialSubject.test_data = false)],
  ['the ends swapped', (c: any) => Object.assign(c.credentialSubject, { low: 50, high: 10 })],
  ['no status', (c: any) => delete c.credentialStatus],
  ['a holder that is not a wallet', (c: any) => (c.credentialSubject.id = 'did:web:example.com')],
  ['a field nobody defined', (c: any) => (c.credentialSubject.patient_reading = 37)],
])('the full shape refuses %s', async (_what, change) => {
  const credential = result()
  change(credential)
  expect(await shapeProblems(credential, 'full')).not.toEqual([])
})

test('the presentation shape accepts a few fields, but still checks them', async () => {
  const credential = result()
  credential.credentialSubject = { id: HOLDER, finding: FINDING }
  expect(await shapeProblems(credential, 'presentation')).toEqual([])
  expect(await shapeProblems(credential, 'full')).not.toEqual([])
  credential.credentialSubject.finding = 'Lizard'
  expect(await shapeProblems(credential, 'presentation')).not.toEqual([])
})

test('the pinned Citizen Card context is the one the Citizenship Office publishes', async () => {
  const { existsSync, readFileSync } = await import('node:fs')
  const theirs = '../utopia-citizenship/vocab/CitizenCard-v1.jsonld'
  if (existsSync(theirs)) expect(readFileSync('vocab/pinned/CitizenCard-v1.jsonld', 'utf8')).toBe(readFileSync(theirs, 'utf8'))
})
