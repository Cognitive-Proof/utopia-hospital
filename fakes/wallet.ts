// FAKE wallet connection: no DIDComm, no keys, no signatures. An "invitation" is a page here with a button for each
// thing a wallet could do. Exchanges are in MongoDB, as the kit's are, so they survive a restart.
import { randomInt, randomUUID } from 'node:crypto'

import { assertFakesAllowed } from '../lib/config'
import type { OpenWallet } from '../lib/wallet/types'
import { FAKE_CITIZENS } from './people'

type FakeExchange = { _id: string; kind: 'card' | 'offer'; challenge?: string; done?: boolean; credential?: unknown; holder?: string }
const HOLDER = 'did:key:z6MkFAKEholderFAKEholderFAKEholderFAKEholderFAKE'

export const openFakeWallet: OpenWallet = async ({ app, db, config, handlers }) => {
  assertFakesAllowed(config)
  const exchanges = db.collection<FakeExchange>('fake_exchanges')
  const statuses = db.collection<{ _id: number; revoked: boolean }>('fake_statuses')
  const domain = new URL(config.publicUrl).host

  app.get('/fakes/wallet/:id', async (req, res) => {
    const exchange = await exchanges.findOne({ _id: req.params.id, kind: 'card' })
    if (!exchange || exchange.done) return void res.status(404).send('FAKE wallet: no such invitation, or already answered')
    const button = (value: string, label: string) => `<p><button name="do" value="${value}" style="font:inherit;padding:.5em 1em">${label}</button></p>`
    res.send(`<!doctype html><title>FAKE wallet</title><body style="font:18px system-ui;max-width:32em;margin:4em auto"><h1>FAKE wallet</h1>
      <p>For development only. Utopia Hospital asks for your citizen number.</p><form method="get" action="${req.params.id}/answer">
      ${FAKE_CITIZENS.map((c) => button(c.citizen_number, `Show ${c.given_name}’s Citizen Card and take the result`)).join('')}
      ${button('invalid', 'Show a card that does not verify')}${button('decline', 'Decline')}</form>`)
  })
  app.get('/fakes/wallet/:id/answer', async (req, res) => {
    const exchange = await exchanges.findOneAndUpdate({ _id: req.params.id, kind: 'card', done: { $ne: true } }, { $set: { done: true } })
    if (!exchange) return void res.status(404).send('FAKE wallet: already answered')
    const what = String(req.query.do)
    if (what === 'decline') await handlers.onCard({ id: exchange._id, declined: true })
    else {
      const valid = what !== 'invalid'
      const challenge = exchange.challenge!
      const presentation = { FAKE: { citizen_number: valid ? what : FAKE_CITIZENS[0]!.citizen_number, valid, challenge, domain }, type: ['VerifiablePresentation'], holder: HOLDER }
      await handlers.onCard({ id: exchange._id, presentation, challenge, domain, connectionId: `fake-${exchange._id}` })
    }
    res.send('<!doctype html><title>FAKE wallet</title><body style="font:18px system-ui;max-width:32em;margin:4em auto"><h1>FAKE wallet</h1><p>Answered. Go back to the hospital’s page.</p>')
  })

  return {
    did: 'did:web:fake-hospital.invalid',
    async requestCard() {
      const id = randomUUID()
      await exchanges.insertOne({ _id: id, kind: 'card', challenge: randomUUID() })
      return { id, invitationUrl: `${config.publicUrl}/fakes/wallet/${id}` }
    },
    async offerResult({ credential, holder }) {
      const id = randomUUID()
      await exchanges.insertOne({ _id: id, kind: 'offer', credential, holder })
      setTimeout(() => void handlers.onOffer({ id, state: 'issued' }), Math.min(1500, config.resultDelaySeconds * 1000))
      return { id }
    },
    status: {
      async allocate() {
        const index = randomInt(131_072)
        await statuses.insertOne({ _id: index, revoked: false })
        const url = `${config.publicUrl}/status/1`
        return { index, entry: { id: `${url}#${index}`, type: 'BitstringStatusListEntry', statusPurpose: 'revocation', statusListIndex: String(index), statusListCredential: url } }
      },
      revoke: (index) => statuses.updateOne({ _id: index }, { $set: { revoked: true } }),
      credential: async () => ({ FAKE: 'not a status list', revoked: (await statuses.find({ revoked: true }).toArray()).map((s) => s._id) }),
    },
    close: async () => undefined,
  }
}
