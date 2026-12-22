import Link from 'next/link'

import { CATALOGUE } from '@/lib/catalogue'
import { OrderButton } from './order-button'

export default function Home() {
  return (
    <>
      <h1>Find out whether you are human.</h1>
      <p className="lede">
        Order a laboratory test. We compare you with the most extreme values a person is documented to have survived, and confirm that you are
        somewhere in between. No sample, no questions, no appointment.
      </p>
      <p className="muted">To date the hospital has never had to deliver bad news, or any news.</p>
      <ul className="catalogue" id="tests">
        {CATALOGUE.map((test) => (
          <li key={test.code}>
            <div>
              <h2>
                <Link href={`/tests/${test.code}`}>{test.name}</Link>
              </h2>
              <p>{test.blurb}</p>
            </div>
            <OrderButton code={test.code} name={test.name} />
          </li>
        ))}
      </ul>
    </>
  )
}
