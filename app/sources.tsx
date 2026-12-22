import type { Test } from '@/lib/catalogue'

export function Sources({ test }: { test: Test }) {
  return (
    <ul className="sources">
      {([['Lowest', test.low], ['Highest', test.high]] as const).map(([label, bound]) => (
        <li key={label}>
          <p>
            <strong>
              {label}: {bound.value} {test.unit === 'pH' ? '' : test.unit}
            </strong>
          </p>
          <p>{bound.note}</p>
          <p className="muted">
            <a href={bound.source.url} target="_blank" rel="noreferrer">
              {bound.source.title}
            </a>
            . {bound.source.publication}.
          </p>
        </li>
      ))}
    </ul>
  )
}

export const Range = ({ test }: { test: Test }) => (
  <p className="range">
    {test.low.value} to {test.high.value} {test.unit !== 'pH' && <small>{test.unit}</small>}
  </p>
)
