// The LabResultCredential (utopia-world/docs/phase-4-contracts.md): what goes in it, and the check that it fits the
// hospital's own `full` shape before it is offered for signing.
//
// The context and shapes are published by the hospital and immutable: these URLs are identifiers and stay the same
// whatever host the site runs on. The files are in vocab/.
import { readFileSync } from 'node:fs'
import path from 'node:path'

import env from '@zazuko/env'
import { named as credentialsContexts } from '@digitalbazaar/credentials-context'
import jsonld from 'jsonld'
import { Parser } from 'n3'
import SHACLValidator from 'rdf-validate-shacl'

import { FINDING, RANGE_KIND, type Test } from './catalogue'
import type { Json } from './wallet/types'

const HOSPITAL = 'https://hospital.utopia-world.dev'
export const LAB_RESULT = {
  type: 'LabResultCredential',
  typeId: `${HOSPITAL}/credentials/LabResult/v1`,
  context: `${HOSPITAL}/contexts/LabResult/v1.jsonld`,
  fullShape: `${HOSPITAL}/shapes/LabResult/v1-full.ttl`,
  presentationShape: `${HOSPITAL}/shapes/LabResult/v1-presentation.ttl`,
} as const
export const CITIZEN_CARD_TYPE = 'https://citizens.utopia-world.dev/credentials/CitizenCard/v1'
const CITIZEN_CARD_CONTEXT = 'https://citizens.utopia-world.dev/contexts/CitizenCard/v1.jsonld'

const VC_V2 = 'https://www.w3.org/ns/credentials/v2'
const LIFETIME_DAYS = 90
const VOCAB_DIR = path.resolve(process.cwd(), 'vocab')
export const vocabFile = (name: string) => path.join(VOCAB_DIR, name)

export const CONTEXT = JSON.parse(readFileSync(vocabFile('LabResult-v1.jsonld'), 'utf8')) as Json
/** Everything the DIDComm side has to read: our credential, and the Citizenship Office's card (its published file, unchanged). */
export const WALLET_CONTEXTS: Record<string, unknown> = {
  [LAB_RESULT.context]: CONTEXT,
  [CITIZEN_CARD_CONTEXT]: JSON.parse(readFileSync(vocabFile('pinned/CitizenCard-v1.jsonld'), 'utf8')),
}
const CONTEXTS: Record<string, unknown> = { [LAB_RESULT.context]: CONTEXT, [VC_V2]: credentialsContexts.get('v2').context }

// Whole seconds, as the shapes and every date library agree on
const timestamp = (date: Date) => date.toISOString().replace(/\.\d{3}Z$/, 'Z')

/** Unsigned, and without credentialSubject.id: that is bindTo's, or the kit's when it signs. */
export function labResultCredential(options: {
  issuer: string
  status: Json
  test: Test
  /** When the patient ordered it. Nothing was collected, but it was not collected then. */
  collectedAt: Date
  now?: Date
}): Json {
  const { issuer, status, test, collectedAt, now = new Date() } = options
  return {
    '@context': [VC_V2, LAB_RESULT.context],
    type: ['VerifiableCredential', LAB_RESULT.type],
    issuer,
    validFrom: timestamp(now),
    validUntil: timestamp(new Date(now.getTime() + LIFETIME_DAYS * 86_400_000)),
    credentialStatus: status,
    credentialSubject: {
      test_code: test.code,
      test_name: test.name,
      low: test.low.value,
      high: test.high.value,
      unit: test.unit,
      range_kind: RANGE_KIND,
      finding: FINDING,
      // One URL for two sources: the hospital's page for the test, which cites both
      source_url: `${HOSPITAL}/tests/${test.code}`,
      collected_at: timestamp(collectedAt),
      test_data: true,
    },
  }
}

export const bindTo = (credential: Json, holder: string): Json => ({
  ...credential,
  credentialSubject: { id: holder, ...(credential.credentialSubject as Json) },
})

const shapes = {
  full: new SHACLValidator(env.dataset(new Parser().parse(readFileSync(vocabFile('LabResult-v1-full.ttl'), 'utf8')) as never), { factory: env as never }),
  presentation: new SHACLValidator(env.dataset(new Parser().parse(readFileSync(vocabFile('LabResult-v1-presentation.ttl'), 'utf8')) as never), { factory: env as never }),
}

/** What is wrong with a credential, by one of the hospital's own shapes. Empty means it fits. */
export async function shapeProblems(credential: Json, shape: keyof typeof shapes = 'full'): Promise<string[]> {
  const { proof: _proof, ...unsigned } = credential
  let nquads: string
  try {
    nquads = (await jsonld.toRDF(unsigned as never, {
      format: 'application/n-quads',
      safe: true, // a term the contexts don't define is an error, not silently dropped
      documentLoader: async (url: string) => {
        if (!CONTEXTS[url]) throw new Error(`context not pinned: ${url}`)
        return { documentUrl: url, document: CONTEXTS[url] }
      },
    } as never)) as unknown as string
  } catch (error) {
    return [`not usable JSON-LD: ${(error as Error).message}`]
  }
  const quads = new Parser({ format: 'N-Quads' }).parse(nquads)
  // A shape that matches nothing conforms, so check that there is something for it to match
  if (!quads.some((q) => q.object.value === `${HOSPITAL}/vocab/${LAB_RESULT.type}`)) return ['not a LabResultCredential']
  const report = await shapes[shape].validate(env.dataset(quads as never) as never)
  return report.conforms ? [] : report.results.flatMap((r) => (r.detail?.length ? r.detail : [r])).map((r) => `${r.path && 'value' in r.path ? String(r.path.value).split(/[/#]/).pop() : 'credential'}: ${r.message.map((m) => m.value).join(', ') || r.sourceConstraintComponent?.value.split('#').pop()}`)
}
