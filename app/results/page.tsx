'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'

import type { OrderView } from '@/lib/orders'
import { useRequireSession } from '@/lib/use-require-session'

const where = (o: OrderView) =>
  o.revoked ? 'Revoked' : !o.ready ? 'Under consideration' : o.delivery?.state === 'issued' ? 'Human. In your wallet' : 'Human'

export default function Results() {
  const session = useRequireSession()
  const [orders, setOrders] = useState<OrderView[]>()
  const [error, setError] = useState(false)
  useEffect(() => {
    if (!session) return
    fetch('/api/orders')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error())))
      .then(setOrders, () => setError(true))
  }, [session])

  return (
    <>
      <h1>My results</h1>
      {error && <p className="error">Your results could not be fetched. Please reload the page.</p>}
      {orders?.length === 0 && (
        <p className="lede">
          You have not been tested, so we cannot rule anything out. <Link href="/#tests">Choose a test</Link>.
        </p>
      )}
      {!!orders?.length && (
        <table className="results">
          <thead>
            <tr>
              <th scope="col">Test</th>
              <th scope="col">Ordered</th>
              <th scope="col">Finding</th>
            </tr>
          </thead>
          <tbody>
            {orders.map((o) => (
              <tr key={o.id}>
                <td>
                  <Link href={`/results/${o.id}`}>{o.name}</Link>
                </td>
                <td>{new Date(o.createdAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</td>
                <td>{where(o)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  )
}
