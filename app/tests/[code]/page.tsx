import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { OrderButton } from '@/app/order-button'
import { Range, Sources } from '@/app/sources'
import { CATALOGUE, DISCLAIMER, findTest } from '@/lib/catalogue'

type Props = { params: Promise<{ code: string }> }
export const generateStaticParams = () => CATALOGUE.map(({ code }) => ({ code }))
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: findTest((await params).code)?.name }
}

export default async function TestPage({ params }: Props) {
  const test = findTest((await params).code)
  if (!test) notFound()
  return (
    <article className="sheet">
      <h1>{test.name}</h1>
      <p className="lede">{test.blurb}</p>
      <p className="notice">{DISCLAIMER}</p>
      <h2>Survivable extremes</h2>
      <Range test={test} />
      <p>These are single, desperate cases that ended well, most of them in intensive care. This is not a normal or a safe range.</p>
      <div className="actions">
        <OrderButton code={test.code} name={test.name} />
      </div>
      <h2>Sources</h2>
      <Sources test={test} />
    </article>
  )
}
