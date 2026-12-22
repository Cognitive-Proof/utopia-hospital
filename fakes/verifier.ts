// FAKE verifier: believes whatever the fake wallet's presentation says about itself. It checks no cryptography.
import { CITIZEN_CARD_TYPE } from '../lib/credential'
import type { Verifier } from '../lib/verifier'

export function fakeVerifier(): Verifier {
  return {
    async verifyPresentation({ presentation, challenge, domain }) {
      const fake = presentation.FAKE as { citizen_number: string; valid: boolean; challenge: string; domain: string } | undefined
      if (!fake) throw new Error('the FAKE verifier only knows FAKE presentations')
      const verified = fake.valid && fake.challenge === challenge && fake.domain === domain
      return {
        verified,
        holder: presentation.holder as string,
        presentation: { status: 'pass' },
        credentials: [{ credentialType: CITIZEN_CARD_TYPE, disclosed: { id: presentation.holder, citizen_number: fake.citizen_number } }],
        errors: verified ? [] : [{ code: 'FAKE_REFUSAL' }],
      }
    },
  }
}
