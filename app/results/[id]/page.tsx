'use client'

import Link from 'next/link'
import { useParams } from 'next/navigation'
import QRCode from 'qrcode'
import { useCallback, useEffect, useState } from 'react'

import { Range, Sources } from '@/app/sources'
import { DISCLAIMER, FINDING } from '@/lib/catalogue'
import type { OrderView } from '@/lib/orders'
import { useRequireSession } from '@/lib/use-require-session'

const STEPS = [
  'Looking for your file. You do not have a file. Opening a file.',
  'Confirming that no sample is required.',
  'Requesting a second opinion from the doctor in the next chair.',
  'Comparing you with everyone who has ever lived.',
  'Waiting for the ink on the stamp.',
]

const PROBLEMS: Record<string, string> = {
  card_declined: 'You declined to show your Citizen Card, so the result stays here.',
  card_not_verified: 'That Citizen Card could not be verified, so we did not hand over the result.',
  card_of_someone_else: 'That Citizen Card belongs to somebody else. Results go only to the citizen who is signed in.',
  verifier_unavailable: 'We could not check your Citizen Card just now. Nothing was handed over.',
  result_declined: 'You declined the result in your wallet. It has not changed.',
  wallet_failed: 'The exchange with your wallet ended early. Invitations last ten minutes.',
  internal: 'Something went wrong on our side. Nothing was handed over.',
}

export default function ResultPage() {
  const { id } = useParams<{ id: string }>()
  const session = useRequireSession()
  const [order, setOrder] = useState<OrderView>()
  const [error, setError] = useState<string>()
  // When the answer arrived, by this computer's clock: the wait is measured from what the server says is left
  const [arrived, setArrived] = useState(0)

  const accept = useCallback((next: OrderView) => {
    setOrder(next)
    setArrived(Date.now())
    setError(undefined)
  }, [])
  const load = useCallback(async () => {
    const response = await fetch(`/api/orders/${id}`)
    const body = await response.json()
    if (!response.ok) throw new Error(body.error)
    accept(body)
  }, [id, accept])

  useEffect(() => {
    if (session) load().catch((e: Error) => setError(e.message || 'The hospital did not answer.'))
  }, [session, load])

  // Come back when the result is due, and while a wallet is at work
  const state = order?.delivery?.state
  const moving = state === 'awaiting_card' || state === 'checking' || state === 'offered'
  useEffect(() => {
    if (!order || (order.ready && !moving)) return
    const timer = setTimeout(() => load().catch(() => setOrder({ ...order })), order.ready ? 2000 : Math.max(500, order.remainingMs + 100))
    return () => clearTimeout(timer)
  }, [order, moving, load])

  if (error && !order) return <p className="error">{error}</p>
  if (!order) return <p className="muted">Fetching your file.</p>
  if (!order.ready || !order.test) return <Waiting order={order} arrived={arrived} />
  return (
    <article className="sheet">
      <h1>{order.name}</h1>
      <p className="notice">{DISCLAIMER}</p>
      <p>A living human can be anywhere from</p>
      <Range test={order.test} />
      <p>You are living, and so you are in this range. We are not able to be more specific.</p>
      <p className="finding">{FINDING}</p>
      <dl>
        <dt>Ordered</dt>
        <dd>{new Date(order.createdAt).toLocaleString(undefined, { dateStyle: 'long', timeStyle: 'short' })}</dd>
        <dt>Sample</dt>
        <dd>None taken</dd>
        <dt>Range shown</dt>
        <dd>Survivable extremes. Not normal, not safe, not a target.</dd>
        <dt>Follow-up</dt>
        <dd>None. Carry on.</dd>
      </dl>
      <Collect order={order} accept={accept} />
      <h2 style={{ marginTop: 32 }}>Sources</h2>
      <Sources test={order.test} />
    </article>
  )
}

function Waiting({ order, arrived }: { order: OrderView; arrived: number }) {
  const total = Math.max(1, Date.parse(order.readyAt) - Date.parse(order.createdAt))
  const [, tick] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 500)
    return () => clearInterval(timer)
  }, [])
  const left = Math.max(0, order.remainingMs - (Date.now() - arrived))
  const done = Math.min(1, 1 - left / total)
  const step = Math.min(STEPS.length - 1, Math.floor(done * STEPS.length))
  return (
    <div className="wait">
      <h1>{order.name}</h1>
      <p className="lede">Your test is being taken extremely seriously. Please remain human.</p>
      <div className="progress" role="progressbar" aria-label="Progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(done * 100)}>
        <div style={{ width: `${done * 100}%` }} />
      </div>
      <ol>
        {STEPS.slice(0, step + 1).map((text, i) => (
          <li key={text} data-state={i === step ? 'now' : 'done'}>
            {text}
          </li>
        ))}
      </ol>
    </div>
  )
}

function Collect({ order, accept }: { order: OrderView; accept: (o: OrderView) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const [copied, setCopied] = useState(false)
  const [qr, setQr] = useState<string>()
  const invitation = order.delivery?.invitationUrl ?? undefined
  useEffect(() => {
    setQr(undefined)
    if (invitation) QRCode.toDataURL(invitation, { width: 520, margin: 1, errorCorrectionLevel: 'L' }).then(setQr, () => undefined)
  }, [invitation])

  async function start() {
    setBusy(true)
    setError(undefined)
    const response = await fetch(`/api/orders/${order.id}/wallet`, { method: 'POST' }).catch(() => undefined)
    const body = await response?.json().catch(() => undefined)
    if (response?.ok) accept(body)
    else setError(body?.error ?? 'The hospital did not answer. Please try again.')
    setBusy(false)
  }

  if (order.revoked) return <p className="error">The hospital has revoked this result. This does not change what you are.</p>
  const { state, reason } = order.delivery ?? {}
  if (state === 'issued') return <p className="notice">This result is in your wallet. It is valid for 90 days, after which you will need to be found human again.</p>

  const again = (label: string, plain = false) => (
    <button className={plain ? 'button button-plain' : 'button'} onClick={start} disabled={busy}>
      {label}
    </button>
  )
  return (
    <section aria-live="polite">
      {error && <p className="error">{error}</p>}
      {state === 'awaiting_card' && invitation ? (
        <div className="collect">
          {qr ? <img src={qr} alt="QR code of the hospital’s invitation for your wallet" /> : <div />}
          <div>
            <h2>Scan this with your wallet</h2>
            <p>
              Your wallet will show one thing from your Citizen Card: the citizen number. If it matches your sign-in, the result follows on the same
              connection.
            </p>
            <div className="actions">
              <button
                className="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(invitation)
                  setCopied(true)
                }}
              >
                {copied ? 'Copied' : 'Copy invitation'}
              </button>
              {again('New invitation', true)}
            </div>
            <details>
              <summary>Invitation link</summary>
              <a className="link" href={invitation}>
                {invitation}
              </a>
            </details>
          </div>
        </div>
      ) : state === 'checking' || state === 'offered' ? (
        <>
          <p className="notice">{state === 'checking' ? 'Checking your Citizen Card.' : 'Your card checked out. Accept the result in your wallet.'}</p>
          <div className="actions">{again('Start over', true)}</div>
        </>
      ) : (
        <>
          {reason && <p className="error">{PROBLEMS[reason]}</p>}
          <div className="actions">
            {again(state ? 'Try again' : 'Put this in my wallet')}
            <Link href="/results">All my results</Link>
          </div>
        </>
      )}
    </section>
  )
}
