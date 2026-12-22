// The verifier's POST /verify-presentation (utopia-world/docs/phase-4-contracts.md). The hospital does not check
// credentials itself.
export type StageReport = { status?: string; code?: string; message?: string }
export type VerificationReport = {
  verified: boolean
  holder?: string
  presentation?: StageReport
  credentials?: { credentialType?: string | null; disclosed?: Record<string, unknown> }[]
  errors?: unknown[]
}
export type VerificationRequest = {
  presentation: Record<string, unknown>
  challenge: string
  domain: string
  expectedTypes: string[]
}
export interface Verifier {
  /** Throws if there is no answer to go by; a refusal is an answer. */
  verifyPresentation(request: VerificationRequest): Promise<VerificationReport>
}

export function httpVerifier(url: string, timeoutMs = 20_000): Verifier {
  return {
    async verifyPresentation(request) {
      const response = await fetch(`${url}/verify-presentation`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(request),
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      })
      if (!response.ok) throw new Error(`the verifier answered ${response.status}`)
      return (await response.json()) as VerificationReport
    },
  }
}
