// Ordering a test, waiting for it, and getting the result into a wallet. All state is in MongoDB, each step moves
// the order on with one atomic update, and nothing is kept in memory, so a restart between any two steps is harmless.
//
//   ordered → (the wait; just a time in the document) → result ready
//   requestDelivery   awaiting_card   the wallet connects and is asked for the Citizen Card
//   onCard            checking        the verifier is asked; the citizen number must be the patient's
//                     refused | declined | failed
//   (offer)           offered         a credential for that presentation's holder
//   onOffer           issued | declined | failed
//
// The hospital keeps what was ordered and where it got to. It keeps no presentation, no claim from the card, and no
// health data: there isn't any.
import { randomUUID } from 'node:crypto'

import type { Collection, Db } from 'mongodb'

import { findTest, type Test } from './catalogue'
import { bindTo, CITIZEN_CARD_TYPE, labResultCredential, shapeProblems } from './credential'
import type { Verifier } from './verifier'
import type { CardResult, OfferState, PresentationQuery, Wallet, WalletHandlers } from './wallet/types'

export type DeliveryState = 'awaiting_card' | 'checking' | 'offered' | 'issued' | 'declined' | 'refused' | 'failed'
export type Reason = 'card_declined' | 'card_not_verified' | 'card_of_someone_else' | 'verifier_unavailable' | 'wallet_failed' | 'result_declined' | 'internal'
export type Delivery = {
  state: DeliveryState
  reason?: Reason
  /** The presentation request this delivery waits on; an answer to any other is ignored. */
  requestId: string
  invitationUrl: string
  /** Whose card may collect it, from the patient's session. Removed once it has been compared. */
  citizenNumber?: string
  offerId?: string
  startedAt: Date
  updatedAt: Date
}
export type Order = {
  _id: string
  userId: string
  test: Test
  createdAt: Date
  readyAt: Date
  delivery?: Delivery
  /** Every status index a credential for this order was offered with, so revoking misses none. */
  statusIndexes: number[]
  issuedAt?: Date
  revokedAt?: Date
}

/** What the patient's browser sees. No ids of exchanges, no citizen number. */
export type OrderView = ReturnType<typeof viewOrder>
export function viewOrder(order: Order, now = new Date()) {
  const ready = order.readyAt <= now
  return {
    id: order._id,
    code: order.test.code,
    name: order.test.name,
    createdAt: order.createdAt.toISOString(),
    readyAt: order.readyAt.toISOString(),
    remainingMs: Math.max(0, order.readyAt.getTime() - now.getTime()),
    ready,
    test: ready ? order.test : null,
    delivery: order.delivery
      ? { state: order.delivery.state, reason: order.delivery.reason ?? null, invitationUrl: order.delivery.state === 'awaiting_card' ? order.delivery.invitationUrl : null }
      : null,
    revoked: Boolean(order.revokedAt),
  }
}

export class OrderError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

export const CARD_QUERY: PresentationQuery[] = [
  {
    type: CITIZEN_CARD_TYPE,
    reveal: ['/credentialSubject/citizen_number'],
    reason: 'So that your lab result goes to you. Utopia Hospital compares the citizen number with your sign-in and does not keep the card.',
  },
]

// A check that was cut off by a restart may be taken up again after this long
const CHECK_TIMEOUT_MS = 50_000
const MAX_ORDERS_PER_DAY = 50

export type Orders = ReturnType<typeof createOrders>
export function createOrders(deps: { db: Db; verifier: Verifier; domain: string; resultDelaySeconds: number; wallet: () => Wallet; log?: (message: string, error?: unknown) => void }) {
  const orders: Collection<Order> = deps.db.collection<Order>('orders')
  const log = deps.log ?? ((message, error) => console.error(message, error ?? ''))

  const settle = async (requestId: string, state: DeliveryState, reason?: Reason) => {
    await orders.updateOne(
      { 'delivery.requestId': requestId, 'delivery.state': { $in: ['awaiting_card', 'checking'] } },
      { $set: { 'delivery.state': state, 'delivery.updatedAt': new Date(), ...(reason ? { 'delivery.reason': reason } : {}) }, $unset: { 'delivery.citizenNumber': '' } },
    )
  }

  async function onCard(result: CardResult) {
    if ('declined' in result) return settle(result.id, 'declined', 'card_declined')
    if ('failed' in result) {
      log(`card request ${result.id}: ${result.failed}`)
      return settle(result.id, 'failed', 'wallet_failed')
    }

    // Take the answer: only one caller can, so a presentation is used once
    const now = new Date()
    const order = await orders.findOneAndUpdate(
      {
        'delivery.requestId': result.id,
        $or: [{ 'delivery.state': 'awaiting_card' }, { 'delivery.state': 'checking', 'delivery.updatedAt': { $lt: new Date(now.getTime() - CHECK_TIMEOUT_MS) } }],
      },
      { $set: { 'delivery.state': 'checking', 'delivery.updatedAt': now } },
      { returnDocument: 'after' },
    )
    if (!order) return
    const expected = order.delivery?.citizenNumber
    if (!expected || order.revokedAt || order.issuedAt) return settle(result.id, 'failed', 'internal')
    if (result.domain !== deps.domain) return settle(result.id, 'refused', 'card_not_verified')

    let report
    try {
      report = await deps.verifier.verifyPresentation({
        presentation: result.presentation,
        challenge: result.challenge,
        domain: deps.domain,
        expectedTypes: [CITIZEN_CARD_TYPE],
      })
    } catch (error) {
      log('the verifier could not be asked', error)
      return settle(result.id, 'failed', 'verifier_unavailable')
    }
    // Anything but a plain `true`, about exactly one Citizen Card held by whoever presented it, is a refusal
    const holder = result.presentation.holder
    const [card, ...others] = Array.isArray(report?.credentials) ? report.credentials : []
    if (
      report?.verified !== true ||
      typeof holder !== 'string' ||
      !holder.startsWith('did:key:') ||
      report.holder !== holder ||
      others.length > 0 ||
      card?.credentialType !== CITIZEN_CARD_TYPE ||
      typeof card.disclosed?.citizen_number !== 'string'
    ) {
      // Codes only: a message could quote the card
      const codes = Array.isArray(report?.errors) ? report.errors.map((e) => (e as { code?: unknown } | null)?.code ?? 'no code') : []
      log(`card request ${result.id}: refused (${codes.join(', ') || 'not one verified Citizen Card of this holder'})`)
      return settle(result.id, 'refused', 'card_not_verified')
    }
    if (card.disclosed.citizen_number !== expected) return settle(result.id, 'refused', 'card_of_someone_else')

    try {
      const wallet = deps.wallet()
      const { index, entry } = await wallet.status.allocate()
      const credential = labResultCredential({ issuer: wallet.did, status: entry, test: order.test, collectedAt: order.createdAt })
      const problems = await shapeProblems(bindTo(credential, holder), 'full')
      if (problems.length) throw new Error(`the lab result does not fit its own shape: ${problems.join('; ')}`)
      // On record before it is offered, so that it can always be revoked; and not offered once revoked
      const recorded = await orders.updateOne({ _id: order._id, revokedAt: { $exists: false } }, { $push: { statusIndexes: index } })
      if (!recorded.modifiedCount) return settle(result.id, 'failed', 'internal')
      const offer = await wallet.offerResult({ credential, holder, connectionId: result.connectionId })
      await orders.updateOne(
        { _id: order._id, 'delivery.requestId': result.id },
        { $set: { 'delivery.state': 'offered', 'delivery.offerId': offer.id, 'delivery.updatedAt': new Date() }, $unset: { 'delivery.citizenNumber': '' } },
      )
    } catch (error) {
      log('could not offer the lab result', error)
      await settle(result.id, 'failed', 'internal')
    }
  }

  async function onOffer({ id, state, error }: { id: string; state: OfferState; error?: string }) {
    if (state === 'offered') return
    if (error) log(`offer ${id}: ${state}: ${error}`)
    const now = new Date()
    const update =
      state === 'issued'
        ? { $set: { 'delivery.state': state, 'delivery.updatedAt': now, issuedAt: now } }
        : // 'failed' can follow 'issued', if the wallet refuses what it received
          {
            $set: { 'delivery.state': state, 'delivery.updatedAt': now, 'delivery.reason': (state === 'declined' ? 'result_declined' : 'wallet_failed') as Reason },
            $unset: { issuedAt: '' as const },
          }
    // A quick wallet can answer before the offer's id has been written down
    for (let attempt = 0; attempt < 20; attempt++) {
      if ((await orders.updateOne({ 'delivery.offerId': id }, update)).matchedCount) return
      // Replaced by a newer invitation: nothing to record, and its status index is already on the order
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
  }

  return {
    handlers: { onCard, onOffer } satisfies WalletHandlers,

    async createIndexes() {
      await orders.createIndex({ userId: 1, createdAt: -1 })
      await orders.createIndex({ 'delivery.requestId': 1 })
      await orders.createIndex({ 'delivery.offerId': 1 })
      await orders.createIndex({ issuedAt: -1 })
    },

    async order(userId: string, testCode: unknown): Promise<OrderView> {
      const test = typeof testCode === 'string' ? findTest(testCode) : undefined
      if (!test) throw new OrderError(400, 'We do not offer that test')
      const now = new Date()
      const recent = await orders.countDocuments({ userId, createdAt: { $gt: new Date(now.getTime() - 86_400_000) } })
      if (recent >= MAX_ORDERS_PER_DAY) throw new OrderError(429, 'You have been found human enough for one day')
      const order: Order = {
        _id: randomUUID(),
        userId,
        test,
        createdAt: now,
        readyAt: new Date(now.getTime() + deps.resultDelaySeconds * 1000),
        statusIndexes: [],
      }
      await orders.insertOne(order)
      return viewOrder(order)
    },

    async list(userId: string): Promise<OrderView[]> {
      return (await orders.find({ userId }).sort({ createdAt: -1 }).limit(100).toArray()).map((o) => viewOrder(o))
    },

    async get(userId: string, id: string): Promise<OrderView> {
      const order = await orders.findOne({ _id: id, userId })
      if (!order) throw new OrderError(404, 'No such result')
      return viewOrder(order)
    },

    /** A fresh invitation for a ready result. Replaces an earlier one, whose answers are then ignored. */
    async requestDelivery(user: { id: string; citizenNumber: string }, id: string): Promise<OrderView> {
      const order = await orders.findOne({ _id: id, userId: user.id })
      if (!order) throw new OrderError(404, 'No such result')
      if (order.readyAt > new Date()) throw new OrderError(409, 'Your result is not ready')
      if (order.revokedAt) throw new OrderError(409, 'This result was revoked')
      if (order.issuedAt) throw new OrderError(409, 'This result is already in your wallet')
      const { id: requestId, invitationUrl } = await deps.wallet().requestCard(CARD_QUERY)
      const now = new Date()
      const delivery: Delivery = { state: 'awaiting_card', requestId, invitationUrl, citizenNumber: user.citizenNumber, startedAt: now, updatedAt: now }
      const updated = await orders.findOneAndUpdate(
        { _id: id, userId: user.id, issuedAt: { $exists: false }, revokedAt: { $exists: false } },
        { $set: { delivery } },
        { returnDocument: 'after' },
      )
      if (!updated) throw new OrderError(409, 'This result can no longer be sent')
      return viewOrder(updated)
    },

    /** For staff: what has been issued. Says nothing about who to. */
    async issued() {
      const list = await orders.find({ statusIndexes: { $ne: [] } }).sort({ createdAt: -1 }).limit(200).toArray()
      return list.map((o) => ({
        orderId: o._id,
        test: o.test.name,
        state: o.delivery?.state,
        issuedAt: o.issuedAt?.toISOString() ?? null,
        revokedAt: o.revokedAt?.toISOString() ?? null,
        statusIndexes: o.statusIndexes,
      }))
    },

    /** Revoke every credential offered for an order. One-way, and safe to repeat. */
    async revoke(id: string) {
      // Marked first: from here on no new offer is made for it
      await orders.updateOne({ _id: id, statusIndexes: { $ne: [] }, revokedAt: { $exists: false } }, { $set: { revokedAt: new Date() } })
      const order = await orders.findOne({ _id: id })
      if (!order) throw new OrderError(404, 'No such result')
      if (!order.revokedAt) throw new OrderError(409, 'Nothing was issued for this order')
      for (const index of order.statusIndexes) await deps.wallet().status.revoke(index)
      return { orderId: order._id, revokedAt: order.revokedAt.toISOString(), statusIndexes: order.statusIndexes }
    },
  }
}
