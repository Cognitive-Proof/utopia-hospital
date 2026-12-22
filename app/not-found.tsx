import Link from 'next/link'

export default function NotFound() {
  return (
    <>
      <h1>We could not find that page.</h1>
      <p className="lede">
        We did look. <Link href="/">Return to reception</Link>.
      </p>
    </>
  )
}
