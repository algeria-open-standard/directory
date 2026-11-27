// Holds the browser reader (src/lib/aos) to the standard: on every published
// example it must give the verdict the format states (formats/hr/README.md),
// and the same answers as the reference implementation.
//
//   pnpm check:examples
//
// The repository of the standard is expected beside this one; AOS_STANDARD
// names another place.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { createServer } from 'vite'

const web = path.resolve(import.meta.dirname, '..')
const standard = process.env.AOS_STANDARD ?? path.resolve(web, '..', '..', 'algeria-open-standard')
const examples = path.join(standard, 'formats', 'hr', 'examples')

// the table of formats/hr/README.md: valid, sealed, integrity, chain, origin, the state of each segment, the findings
const EXPECTED = {
  'amine-benali-2026.hr': [true, 'all', 'intact', 'complete', 'known', ['sealed'], []],
  'amine-benali-2028.hr': [true, 'all', 'intact', 'complete', 'known', ['sealed', 'sealed'], []],
  'amine-benali-2028-without-payroll.hr': [true, 'all', 'intact', 'complete', 'known', ['sealed', 'sealed'], []],
  'amine-benali-2030.hr': [true, 'all', 'intact', 'complete', 'known', ['sealed', 'sealed', 'sealed'], []],
  'amine-benali-2026-unsealed.hr': [true, 'none', 'unproven', 'complete', 'unknown', ['unsealed'], ['warning unsealed 1']],
  'amine-benali-2030-mixed.hr': [true, 'some', 'intact', 'complete', 'unknown', ['sealed', 'unsealed', 'sealed'], ['warning unsealed 2']],
  'amine-benali-2030-sealed-late.hr': [true, 'all', 'intact', 'complete', 'known', ['sealed', 'sealed', 'sealed'], ['warning sealed-later 2']],
  'amine-benali-2030-seal-removed.hr': [false, 'some', 'broken', 'complete', 'unknown', ['sealed', 'unsealed', 'sealed'], ['error seal-removed 2', 'warning unsealed 2']],
}

// the reader names the reason a key is not known; the reference has one code for it
const code = (c) => (c === 'origin-unknown-key' ? 'origin-unknown' : c)
const shape = (r) => [r.valid, r.sealed, r.integrity, r.chain, r.origin, r.segments.map((s) => s.sealing), r.findings.map((f) => `${f.level} ${code(f.code)} ${f.segment ?? ''}`.trim()).sort()]
const covered = (r) => r.segments.map((s) => s.covered)
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

const server = await createServer({ root: web, server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
let failed = 0
try {
  const reader = await server.ssrLoadModule('/src/lib/aos/verify.ts')
  const reference = await import(pathToFileURL(path.join(standard, 'impl', 'js', 'src', 'container.mjs')).href)
  const trust = JSON.parse(readFileSync(path.join(examples, 'trust.json'), 'utf8'))
  // what the directory does for the page, done here by the trust store of the examples
  const lookup = async (kid) => trust.keys.find((k) => k.kid === kid) ?? null

  for (const [name, expected] of Object.entries(EXPECTED)) {
    const bytes = readFileSync(path.join(examples, name))
    const mine = await reader.verify(new Uint8Array(bytes), lookup)
    const theirs = reference.verify(bytes, { trust })
    const problems = []
    if (!same(shape(mine), expected)) problems.push(`the table says ${JSON.stringify(expected)}`)
    if (!same(shape(mine), shape(theirs))) problems.push(`the reference says ${JSON.stringify(shape(theirs))}`)
    if (!same(covered(mine), covered(theirs))) problems.push(`the reference covers ${JSON.stringify(covered(theirs))}, the reader ${JSON.stringify(covered(mine))}`)
    if (problems.length) failed++
    console.log(`${problems.length ? 'FAIL' : 'ok  '} ${name}: ${JSON.stringify(shape(mine))}${problems.map((p) => `\n       ${p}`).join('')}`)
  }

  // without anyone to ask, the reader still answers on sealing, integrity and chain, and knows no origin
  const alone = await reader.verify(new Uint8Array(readFileSync(path.join(examples, 'amine-benali-2028.hr'))))
  const expectedAlone = [true, 'all', 'intact', 'complete', 'unknown']
  const gotAlone = [alone.valid, alone.sealed, alone.integrity, alone.chain, alone.origin]
  if (!same(gotAlone, expectedAlone)) failed++
  console.log(`${same(gotAlone, expectedAlone) ? 'ok  ' : 'FAIL'} amine-benali-2028.hr without a directory: ${JSON.stringify(gotAlone)}`)

  // the version a header declares: two segments that say nothing of the seals before them are read when they
  // declare "0.1", which had no such statement, and refused when they declare "0.2", where it is required
  const { writeZip } = await import(pathToFileURL(path.join(standard, 'impl', 'js', 'src', 'zip.mjs')).href)
  const { digest } = await import(pathToFileURL(path.join(standard, 'impl', 'js', 'src', 'seal.mjs')).href)
  const twoSegments = (aos) => {
    const header = (sequence, previous) => Buffer.from(JSON.stringify({ aos, format: { id: 'aos-test', version: '0.1' }, sequence, id: `urn:uuid:5b1c2d3e-00a${sequence}-4a00-8000-000000000001`, createdAt: `202${5 + sequence}-06-30T15:00:00Z`, issuer: trust.keys[0].holder, previous, parts: [] }, null, 2) + '\n')
    const first = header(1, null)
    const second = header(2, { sequence: 1, digest: digest(first) })
    return new Uint8Array(writeZip([{ name: 'mimetype', data: Buffer.from('application/vnd.aos.aos-test+zip', 'ascii') }, { name: 'segments/0001/segment.json', data: first }, { name: 'segments/0002/segment.json', data: second }]))
  }
  for (const [aos, expected] of [['0.1', [true, 'none', 'unproven', 'complete', 'unknown']], ['0.2', [false, 'none', 'broken', 'complete', 'unknown']]]) {
    const mine = await reader.verify(twoSegments(aos), lookup)
    const theirs = reference.verify(Buffer.from(twoSegments(aos)), { trust })
    const got = [mine.valid, mine.sealed, mine.integrity, mine.chain, mine.origin]
    const ok = same(got, expected) && same(got, [theirs.valid, theirs.sealed, theirs.integrity, theirs.chain, theirs.origin])
    if (!ok) failed++
    console.log(`${ok ? 'ok  ' : 'FAIL'} two segments declaring "${aos}" without "previous.sealing": ${JSON.stringify(got)}`)
  }
} finally {
  await server.close()
}
console.log(failed ? `\n${failed} check(s) fail` : '\nthe browser reader agrees with the table and with the reference on every example')
process.exit(failed ? 1 : 0)
