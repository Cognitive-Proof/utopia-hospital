// Prints the README's table of tests and sources from the catalogue: npx tsx scripts/sources.ts
import { CATALOGUE, type Bound } from '../lib/catalogue'

const cell = (bound: Bound) => `**${bound.value}**. ${bound.note} [${bound.source.publication}](${bound.source.url})`
console.log('| Test | Low | High |\n|---|---|---|')
for (const test of CATALOGUE) console.log(`| ${test.name}, ${test.unit}<br>\`${test.code}\` | ${cell(test.low)} | ${cell(test.high)} |`)
