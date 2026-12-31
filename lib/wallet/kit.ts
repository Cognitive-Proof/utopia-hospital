// The real wallet connection: the shared DIDComm kit (@cognitiveproof/didcomm-kit), which also holds the issuer's key, signs,
// serves /didcomm and /.well-known/did.json, and keeps every exchange in MongoDB.
import { createAgent, createStatusList } from '@cognitiveproof/didcomm-kit'

import { shapeProblems, WALLET_CONTEXTS } from '../credential'
import { issuerKeyPem } from '../issuer-key'
import type { Json, OpenWallet } from './types'

const CARD = 'citizen-card'
const RESULT = 'lab-result'

export const openKitWallet: OpenWallet = async ({ app, db, config, handlers }) => {
  const agent = await createAgent({
    app,
    publicUrl: config.publicUrl,
    db,
    walletKey: config.walletKey,
    // Until the wallets in use know the names of didcomm-kit 0.2
    formatNames: 'utopia',
    label: 'Utopia Hospital',
    contexts: WALLET_CONTEXTS,
    issuer: { privateKeyPem: issuerKeyPem(config), certificatesPem: config.issuerCertsPem, publishedKeys: config.publishedKeys, did: config.issuerDid },
    // The last look, at exactly what is about to be signed
    async checkCredential(credential) {
      const problems = await shapeProblems(credential, 'full')
      if (problems.length) throw new Error(`does not fit the full shape: ${problems.join('; ')}`)
    },
    onResult: {
      [CARD]: (result) =>
        handlers.onCard(
          !result.declined ? { ...result, presentation: result.presentation as Json } : result.error ? { id: result.id, failed: result.error } : { id: result.id, declined: true },
        ),
    },
    onState: {
      [RESULT]: ({ id, state, error }) => (state === 'connected' ? undefined : handlers.onOffer({ id, state, error })),
    },
  })
  // Verifiers take the list only from the issuer's own did:web host, so a local run that speaks for the published
  // hospital (ISSUER_DID) names the published address
  const origin = config.issuerDid ? `https://${decodeURIComponent(config.issuerDid.slice('did:web:'.length))}` : config.publicUrl
  const status = createStatusList({ db, issuer: agent.did, url: `${origin}/status/1`, sign: (credential) => agent.sign(credential) })
  return {
    did: agent.did,
    status: {
      allocate: async () => {
        const { index, entry } = await status.allocate()
        return { index, entry: { ...entry } }
      },
      revoke: (index) => status.revoke(index),
      credential: () => status.credential(),
    },
    requestCard: (query) =>
      agent.requestPresentation({ kind: CARD, query, domain: new URL(config.publicUrl).host, goal: 'Collect your lab result from Utopia Hospital' }),
    offerResult: ({ credential, holder, connectionId }) => agent.offerCredential({ kind: RESULT, credential, holder, connectionId }),
    close: () => agent.shutdown(),
  }
}
