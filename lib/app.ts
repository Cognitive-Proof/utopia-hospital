// The hospital's Express app: Better Auth, the patients' and staff API, the wallet connection, and what an issuer
// publishes. server.ts adds the pages; the tests use it as it is.
import { createHash, timingSafeEqual } from 'node:crypto'

import { fromNodeHeaders, toNodeHandler } from 'better-auth/node'
import express, { type NextFunction, type Request, type Response } from 'express'
import type { Db } from 'mongodb'

import { CITIZEN_NUMBER, createAuth } from './auth'
import type { Config } from './config'
import { LAB_RESULT, vocabFile } from './credential'
import { createOrders, OrderError } from './orders'
import type { Verifier } from './verifier'
import type { OpenWallet, Wallet } from './wallet/types'

const digest = (value: string) => createHash('sha256').update(value).digest()

export async function createApp(deps: { config: Config; db: Db; verifier: Verifier; openWallet: OpenWallet; before?: (app: express.Express) => void }) {
  const { config, db } = deps
  const app = express()
  app.disable('x-powered-by')
  app.use((_req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'strict-origin-when-cross-origin' })
    next()
  })
  app.get('/health', (_req, res) => void res.type('text/plain').send('ok'))
  deps.before?.(app)

  // Better Auth and the wallet connection read their own bodies: they come before any body parser
  const auth = createAuth(config, db)
  app.all('/api/auth/{*splat}', toNodeHandler(auth))

  let wallet: Wallet
  const orders = createOrders({ db, verifier: deps.verifier, domain: new URL(config.publicUrl).host, resultDelaySeconds: config.resultDelaySeconds, wallet: () => wallet })
  await orders.createIndexes()
  wallet = await deps.openWallet({ app, db, config, handlers: orders.handlers })

  // ---- Patients ----

  type Patient = { id: string; citizenNumber: string }
  const patientOf = async (req: Request): Promise<Patient> => {
    const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) })
    const citizenNumber = session?.user.citizenNumber
    if (!session || !citizenNumber || !CITIZEN_NUMBER.test(citizenNumber)) throw new OrderError(401, 'Sign in with Utopia ID first')
    return { id: session.user.id, citizenNumber }
  }
  const json = express.json({ limit: '10kb' })

  app.use(['/api/orders', '/api/admin'], (_req, res, next) => {
    res.set('Cache-Control', 'no-store')
    next()
  })
  app.post('/api/orders', json, async (req, res) => {
    const patient = await patientOf(req)
    res.status(201).json(await orders.order(patient.id, req.body?.test))
  })
  app.get('/api/orders', async (req, res) => void res.json(await orders.list((await patientOf(req)).id)))
  app.get('/api/orders/:id', async (req, res) => void res.json(await orders.get((await patientOf(req)).id, req.params.id)))
  app.post('/api/orders/:id/wallet', async (req, res) => void res.json(await orders.requestDelivery(await patientOf(req), req.params.id)))

  // ---- Staff ----

  const requireStaff = (req: Request, res: Response, next: NextFunction) => {
    const given = /^Bearer (.+)$/.exec(req.get('authorization') ?? '')?.[1]
    if (config.adminToken && given && timingSafeEqual(digest(given), digest(config.adminToken))) return next()
    res.status(401).set('WWW-Authenticate', 'Bearer').json({ error: 'Staff only' })
  }
  app.get('/api/admin/results', requireStaff, async (_req, res) => void res.json(await orders.issued()))
  app.post('/api/admin/results/:id/revoke', requireStaff, async (req, res) => void res.json(await orders.revoke(String(req.params.id))))

  // ---- What an issuer publishes ----

  const publish = (url: string, file: string, type: string) =>
    app.get(new URL(url).pathname, (_req, res) => {
      res.type(type).set('Cache-Control', 'public, max-age=31536000, immutable').set('Access-Control-Allow-Origin', '*')
      res.sendFile(vocabFile(file))
    })
  publish(LAB_RESULT.context, 'LabResult-v1.jsonld', 'application/ld+json')
  publish(LAB_RESULT.fullShape, 'LabResult-v1-full.ttl', 'text/turtle')
  publish(LAB_RESULT.presentationShape, 'LabResult-v1-presentation.ttl', 'text/turtle')
  app.get('/status/1', async (_req, res) => {
    // Short: a verifier should hear of a revocation within minutes
    res.type('application/vc+ld+json').set('Cache-Control', 'public, max-age=60').set('Access-Control-Allow-Origin', '*')
    res.send(JSON.stringify(await wallet.status.credential()))
  })
  app.get('/api/issuer', (_req, res) => void res.json({ did: wallet.did, credentialType: LAB_RESULT.typeId, context: LAB_RESULT.context, fakes: [...config.fakes] }))

  app.use('/api', (error: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(error)
    if (error instanceof OrderError) return void res.status(error.status).json({ error: error.message })
    const status = (error as { status?: number }).status
    if (status && status >= 400 && status < 500) return void res.status(status).json({ error: 'That request could not be read' })
    console.error(error)
    res.status(500).json({ error: 'The hospital is having a moment. Please try again.' })
  })

  return { app, wallet, close: () => wallet.close() }
}
