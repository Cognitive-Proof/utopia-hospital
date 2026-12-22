// One process: Express serves the API, sign-in and DIDComm (lib/app.ts) and hands every other request to Next.js.
import 'reflect-metadata'

import { MongoClient } from 'mongodb'
import next from 'next'

import { createApp } from './lib/app'
import { assertFakesAllowed, loadConfig } from './lib/config'
import { httpVerifier } from './lib/verifier'
import { openKitWallet } from './lib/wallet/kit'

const config = loadConfig()
const mongo = await new MongoClient(config.mongoUri).connect()

// Loaded only on request, only on a developer's machine: the Docker image has no fakes/ to load
if (config.fakes.size) assertFakesAllowed(config)
const fakes = config.fakes.size ? await import('./fakes') : undefined
if (fakes) console.warn(`FAKES in use, for development only: ${[...config.fakes].join(', ')}`)

const nextApp = next({ dev: !config.production })
await nextApp.prepare()
const handle = nextApp.getRequestHandler()

const hospital = await createApp({
  config,
  db: mongo.db(),
  verifier: config.fakes.has('verifier') ? fakes!.fakeVerifier() : httpVerifier(config.verifierUrl),
  openWallet: config.fakes.has('wallet') ? fakes!.openFakeWallet : openKitWallet,
  before: (app) => {
    if (config.fakes.has('login')) app.use('/fakes/utopia-id', fakes!.fakeUtopiaId(config))
  },
})
hospital.app.all('/{*splat}', (req, res) => handle(req, res))

const server = hospital.app.listen(config.port, () => {
  console.log(`Utopia Hospital on ${config.publicUrl} (listening on :${config.port}) · issuer ${hospital.wallet.did}`)
})

const shutdown = () => {
  server.close()
  void hospital
    .close()
    .catch(() => undefined)
    .then(() => mongo.close())
    .finally(() => process.exit(0))
}
process.on('SIGTERM', shutdown)
process.on('SIGINT', shutdown)
