import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { expect, test } from 'vitest'

import { fakeUtopiaId, openFakeWallet } from '../fakes'
import { patientFrom } from '../lib/auth'
import { loadConfig } from '../lib/config'

const key = path.join(mkdtempSync(path.join(tmpdir(), 'hospital-')), 'key.pem')
writeFileSync(key, 'not a key: only read, here')
const production = {
  NODE_ENV: 'production' as const,
  PUBLIC_URL: 'https://hospital.utopia-world.dev',
  MONGODB_URI: 'mongodb://example/hospital',
  BETTER_AUTH_SECRET: 'x'.repeat(32),
  WALLET_KEY: 'x'.repeat(32),
  ADMIN_TOKEN: 'x'.repeat(24),
  ISSUER_KEY: key,
  UTOPIA_ID_ISSUER: 'https://id.utopia-world.dev',
  VERIFIER_URL: 'https://verify.utopia-world.dev',
}

test('production needs every setting', () => {
  expect(loadConfig(production)).toMatchObject({ production: true, fakes: new Set() })
  for (const name of Object.keys(production).filter((n) => n !== 'NODE_ENV')) {
    expect(() => loadConfig({ ...production, [name]: undefined }), name).toThrow(name)
  }
  expect(() => loadConfig({ ...production, PUBLIC_URL: 'http://hospital.utopia-world.dev' })).toThrow('https')
  expect(() => loadConfig({ ...production, ADMIN_TOKEN: 'short' })).toThrow('ADMIN_TOKEN')
})

test.each(['login', 'verifier', 'wallet'])('the fake %s cannot be turned on in production, or anywhere but localhost', (fake) => {
  expect(() => loadConfig({ ...production, FAKES: fake })).toThrow('production')
  expect(() => loadConfig({ ...production, FAKES: fake, PUBLIC_URL: 'http://localhost:4103' })).toThrow('production')
  expect(() => loadConfig({ NODE_ENV: 'development', FAKES: fake, PUBLIC_URL: 'https://hospital.utopia-world.dev' })).toThrow('localhost')
  expect(loadConfig({ NODE_ENV: 'development', FAKES: fake }).fakes).toEqual(new Set([fake]))
})

test('the fakes check for themselves, whoever loads them', async () => {
  const config = loadConfig(production)
  expect(() => fakeUtopiaId(config)).toThrow('FAKES')
  await expect(openFakeWallet({ config } as never)).rejects.toThrow('FAKES')
})

test('patients: email from the subject, unverified, and no patient without a citizen number', () => {
  expect(patientFrom({ sub: 'abc', given_name: 'Ada', family_name: 'Starling', citizen_number: 'UT-00000001', email: 'x@example.com', email_verified: true })).toEqual({
    name: 'Ada Starling',
    email: 'abc@id.utopia-world.dev',
    emailVerified: false,
    citizenNumber: 'UT-00000001',
  })
  expect(() => patientFrom({ sub: 'abc' })).toThrow('citizen number')
  expect(() => patientFrom({ sub: 'abc', citizen_number: 'UT-1' })).toThrow('citizen number')
  expect(() => patientFrom({ citizen_number: 'UT-00000001' })).toThrow('subject')
})
