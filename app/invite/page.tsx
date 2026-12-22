import type { Metadata } from 'next'

export const metadata: Metadata = { title: 'An invitation for your wallet' }

// Where an invitation lands when it is opened by a browser or a phone's camera instead of a wallet
export default function InvitePage() {
  return (
    <article className="sheet">
      <h1>This invitation is for your wallet.</h1>
      <p>
        Copy this page’s address and paste it into the wallet that holds your Citizen Card, or scan the code again from
        inside the wallet.
      </p>
      <p>Only do this for a result you ordered yourself. The hospital does not send results to people who did not ask.</p>
    </article>
  )
}
