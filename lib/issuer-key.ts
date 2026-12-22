// The hospital's P-256 issuer key: ISSUER_KEY in production, a file made once in data/ in development.
import { generateKeyPairSync } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import type { Config } from './config'

export function issuerKeyPem(config: Config): string {
  if (config.issuerKeyPem) return config.issuerKeyPem
  if (config.production) throw new Error('set ISSUER_KEY')
  const file = path.resolve('data', 'issuer-key.pem')
  if (!existsSync(file)) {
    mkdirSync(path.dirname(file), { recursive: true })
    const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
    writeFileSync(file, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 })
    console.warn(`no ISSUER_KEY: made a development issuer key in ${file}`)
  }
  return readFileSync(file, 'utf8')
}
