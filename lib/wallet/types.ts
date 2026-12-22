// What the hospital needs from a wallet connection, and from its own issuing key. The DIDComm kit provides it
// (kit.ts); fakes/wallet.ts stands in for it in development.
import type { Express } from 'express'
import type { Db } from 'mongodb'

import type { Config } from '../config'

export type Json = Record<string, unknown>
export type PresentationQuery = { type: string; reveal: string[]; reason: string }

export type CardResult =
  | { id: string; presentation: Json; challenge: string; domain: string; connectionId: string }
  | { id: string; declined: true }
  | { id: string; failed: string }
export type OfferState = 'offered' | 'issued' | 'declined' | 'failed'

/** Registered once, at startup: an answer can arrive after a restart, or at another instance. */
export type WalletHandlers = {
  onCard(result: CardResult): Promise<void>
  onOffer(update: { id: string; state: OfferState; error?: string }): Promise<void>
}

export interface Wallet {
  /** The hospital's issuer DID. */
  did: string
  requestCard(query: PresentationQuery[]): Promise<{ id: string; invitationUrl: string }>
  /** Offers a credential (no credentialSubject.id yet) on an open connection. It is signed for `holder` and nobody else. */
  offerResult(offer: { credential: Json; holder: string; connectionId: string }): Promise<{ id: string }>
  /** The hospital's revocation list. Indexes are random and never reused; revoking is one-way. */
  status: {
    allocate(): Promise<{ index: number; entry: Json }>
    revoke(index: number): Promise<unknown>
    credential(): Promise<Json>
  }
  close(): Promise<void>
}

export type WalletDeps = { app: Express; db: Db; config: Config; handlers: WalletHandlers }
export type OpenWallet = (deps: WalletDeps) => Promise<Wallet>
