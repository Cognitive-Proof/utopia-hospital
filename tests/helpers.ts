// A hospital on a free port with a database of its own, and a browser that keeps cookies. Needs MongoDB: `npm run db`.
import type { AddressInfo } from 'node:net'

import express from 'express'
import { MongoClient } from 'mongodb'
import { expect } from 'vitest'

import { fakeUtopiaId, fakeVerifier, openFakeWallet } from '../fakes'
import { createApp } from '../lib/app'
import { type Config, loadConfig } from '../lib/config'
import type { OrderView } from '../lib/orders'
import type { Verifier } from '../lib/verifier'
import type { OpenWallet } from '../lib/wallet/types'

export const MONGODB_URI = process.env.MONGODB_URI ?? 'mongodb://127.0.0.1:27103'
export const ADMIN_TOKEN = 'test-admin-token-0123456789'
export const newDbName = (label: string) => `hospital-test-${label}-${process.pid}-${Date.now()}`

export async function freePort(): Promise<number> {
  const server = await listen(express())
  await server.close()
  return server.port
}

export async function listen(app: express.Express, port = 0) {
  const server = app.listen(port, '127.0.0.1')
  await new Promise((resolve, reject) => server.once('listening', resolve).once('error', reject))
  return {
    port: (server.address() as AddressInfo).port,
    close: async () => {
      server.closeAllConnections()
      await new Promise((resolve) => server.close(resolve))
    },
  }
}

type Options = { dbName: string; port?: number; verifier?: Verifier; openWallet?: OpenWallet; config?: Partial<Config>; env?: Record<string, string> }

/** The hospital as server.ts puts it together, without the pages. The login is the fake one, unless env.FAKES says no. */
export async function startHospital(options: Options) {
  const mongo = await new MongoClient(MONGODB_URI, { serverSelectionTimeoutMS: 3000 }).connect()
  // The app needs its address before it exists, so the port is taken first
  const outer = express()
  const server = await listen(outer, options.port)
  const config = {
    ...loadConfig({ NODE_ENV: 'test', PORT: String(server.port), FAKES: 'login,verifier,wallet', ADMIN_TOKEN, RESULT_DELAY_SECONDS: '0', ...options.env }),
    ...options.config,
  }
  const db = mongo.db(options.dbName)
  const hospital = await createApp({
    config,
    db,
    verifier: options.verifier ?? fakeVerifier(),
    openWallet: options.openWallet ?? openFakeWallet,
    before: (app) => void app.use('/fakes/utopia-id', fakeUtopiaId(config)),
  })
  outer.use(hospital.app)
  return {
    url: config.publicUrl,
    port: server.port,
    db,
    wallet: hospital.wallet,
    async stop(drop = false) {
      await hospital.close()
      await server.close()
      if (drop) await db.dropDatabase()
      await mongo.close()
    },
  }
}
export type Hospital = Awaited<ReturnType<typeof startHospital>>

export type Browser = ReturnType<typeof newBrowser>
export function newBrowser(origin: string) {
  const cookies = new Map<string, string>()
  const send = async (path: string, init: RequestInit = {}) => {
    const response = await fetch(new URL(path, origin), {
      redirect: 'manual',
      ...init,
      headers: { origin, cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join('; '), ...(init.body ? { 'content-type': 'application/json' } : {}), ...init.headers },
    })
    for (const line of response.headers.getSetCookie()) {
      const [pair] = line.split(';')
      const at = pair!.indexOf('=')
      if (/max-age=0|expires=thu, 01 jan 1970/i.test(line)) cookies.delete(pair!.slice(0, at))
      else cookies.set(pair!.slice(0, at), pair!.slice(at + 1))
    }
    return response
  }
  const json = async <T = any>(path: string, init?: RequestInit): Promise<T> => {
    const response = await send(path, init)
    const body = await response.json()
    if (!response.ok) throw Object.assign(new Error(`${response.status}: ${body.error ?? body.message}`), { status: response.status })
    return body as T
  }
  return {
    send,
    json,
    async signIn(as: string) {
      const { url } = await json('/api/auth/sign-in/social', { method: 'POST', body: JSON.stringify({ provider: 'utopia-id', callbackURL: '/' }) })
      const back = await send(`${url}&as=${as}`)
      const done = await send(back.headers.get('location')!)
      expect(done.headers.get('location')).not.toContain('error')
    },
    order: (test = 'core-temperature') => json<OrderView>('/api/orders', { method: 'POST', body: JSON.stringify({ test }) }),
    get: (id: string) => json<OrderView>(`/api/orders/${id}`),
    toWallet: (id: string) => json<OrderView>(`/api/orders/${id}/wallet`, { method: 'POST' }),
    async settled(id: string): Promise<OrderView> {
      for (let i = 0; i < 300; i++) {
        const order = await json<OrderView>(`/api/orders/${id}`)
        if (order.delivery && !['awaiting_card', 'checking', 'offered'].includes(order.delivery.state)) return order
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
      throw new Error('the delivery did not finish')
    },
  }
}

export const staff = (hospital: { url: string }, path: string, init: RequestInit = {}, token = ADMIN_TOKEN) =>
  fetch(`${hospital.url}/api/admin/results${path}`, { ...init, headers: { authorization: `Bearer ${token}` } })
