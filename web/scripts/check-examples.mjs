// Holds the browser reader (src/lib/aos) to the standard. Each format of the
// standard publishes, beside its example files, what a conforming reader says
// of each one (formats/<format>/examples/vectors.json). This script reads
// those files: it keeps no table of its own.
//
//   pnpm check:examples
//
// - .hr, the format this reader checks in full: the five answers, the state of
//   each segment with the time of each seal, and the findings by code, level
//   and segment must be those of the vector, and those the reference
//   implementation gives.
// - .firm, .books, .invoice, whose rules this reader does not hold: what the
//   core gives (sealing, integrity, chain, origin, each segment, the findings
//   of the core) must be that of the vector, and the report must say that the
//   content was not checked.
//
// The repository of the standard is expected beside this one; AOS_STANDARD
// names another place.
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { createServer } from 'vite'

import { STANDARD_DATA, VOCABULARIES, standardData, standardSource } from './sync-standard.mjs'

const web = path.resolve(import.meta.dirname, '..')
const standard = process.env.AOS_STANDARD ?? path.resolve(web, '..', '..', 'algeria-open-standard')
const examplesOf = (format) => path.join(standard, 'formats', format, 'examples')
const examples = examplesOf('hr')
const json = (file) => JSON.parse(readFileSync(file, 'utf8'))

// the reader names the reason a key is not known; the standard has one code for it
const code = (c) => (c === 'origin-unknown-key' ? 'origin-unknown' : c)
/**
 * What a vector holds of a verdict, drawn from a report of the browser reader
 * the way the reference draws it from its own (impl/js/src/check.mjs,
 * expectationOf): the five answers, each segment with the time of each seal,
 * the findings by segment then code.
 */
const expectationOf = (r, only = () => true) => ({
  valid: r.valid,
  sealed: r.sealed,
  integrity: r.integrity,
  chain: r.chain ?? null,
  origin: r.origin ?? null,
  segments: r.segments.map((s) => ({
    sequence: s.sequence,
    sealing: s.sealing,
    seals: s.seals.map((x) => (x.time?.status === 'proven' || x.time?.status === 'received' ? { time: x.time.status, at: x.time.at } : { time: x.time?.status ?? null })),
  })),
  findings: r.findings
    .map((f) => ({ code: code(f.code), level: f.level, segment: f.segment ?? null }))
    .filter((f) => only(f.code))
    .sort((a, b) => (a.segment ?? 0) - (b.segment ?? 0) || a.code.localeCompare(b.code)),
})
const covered = (r) => r.segments.map((s) => s.covered)
// who witnessed each seal and where in its log: a vector gives the moment, the reference gives these too
const witnesses = (r) => r.segments.flatMap((s) => s.seals.map((x) => (x.time?.status === 'proven' ? [x.time.by?.name, x.time.log?.seq] : [])))
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

const server = await createServer({ root: web, server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
let failed = 0
let passed = 0
const say = (ok, what, more = []) => {
  if (ok) passed++
  else failed++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${more.map((p) => `\n       ${p}`).join('')}`)
}
try {
  const reader = await server.ssrLoadModule('/src/lib/aos/verify.ts')
  const source = (name) => import(pathToFileURL(path.join(standard, 'impl', 'js', 'src', name)).href)
  const reference = await source('container.mjs')
  // one verdict for a file, as the reference's tool, tests and vectors give it: the core, then the rules of the format
  const { judge, expectationOf: referenceExpectation } = await source('check.mjs')

  // ---- the vocabularies the reader checks codes against are those of the standard
  for (const [copy, original] of Object.entries(VOCABULARIES)) {
    const mine = json(path.join(web, 'src', 'lib', 'aos', 'vocab', copy)).codes.map((c) => c.code)
    const theirs = json(path.join(standard, original)).codes.map((c) => c.code)
    say(same(mine, theirs), `src/lib/aos/vocab/${copy} holds the codes of ${original}`, same(mine, theirs) ? [] : ['run: pnpm sync:standard'])
  }

  // ---- what the pages state of the standard (formats, versions, the output of the reference tool) is what it says today
  const stated = readFileSync(STANDARD_DATA, 'utf8').replaceAll('\r', '')
  const today = standardSource(await standardData(standard))
  say(stated === today, 'src/generated/standard.ts is what the registries and the reference tool of the standard say today', stated === today ? [] : ['run: pnpm sync:standard'])

  // ---- .hr: every vector, in full
  const vectors = json(path.join(examples, 'vectors.json'))
  const trust = json(path.join(examples, vectors.trust))
  // what the directory does for the page, done here by the trust store of the examples
  const lookup = async (kid) => trust.keys.find((k) => k.kid === kid) ?? null
  for (const { file, expect } of vectors.vectors) {
    const bytes = readFileSync(path.join(examples, file))
    const mine = await reader.verify(new Uint8Array(bytes), lookup, trust.directories)
    const theirs = judge(bytes, { trust })
    const problems = []
    if (!same(expectationOf(mine), expect)) problems.push(`the vector says   ${JSON.stringify(expect)}`, `the reader says   ${JSON.stringify(expectationOf(mine))}`)
    if (!same(expectationOf(mine), referenceExpectation(theirs))) problems.push(`the reference says ${JSON.stringify(referenceExpectation(theirs))}`)
    if (!same(covered(mine), covered(theirs))) problems.push(`the reference covers ${JSON.stringify(covered(theirs))}, the reader ${JSON.stringify(covered(mine))}`)
    if (!same(witnesses(mine), witnesses(theirs))) problems.push(`the reference names the witnesses ${JSON.stringify(witnesses(theirs))}, the reader ${JSON.stringify(witnesses(mine))}`)
    if (mine.content !== 'checked') problems.push(`the content of a .hr file is said "${mine.content}"`)
    say(problems.length === 0, `${file}: ${mine.valid ? 'valid' : 'NOT valid'}, sealed ${mine.sealed}, integrity ${mine.integrity}, chain ${mine.chain}, origin ${mine.origin}, ${expect.findings.length} finding(s)`, problems)
  }
  const present = readdirSync(examples).filter((f) => f.endsWith('.hr'))
  say(present.length === vectors.vectors.length, `every .hr example is a vector: ${present.length} files, ${vectors.vectors.length} vectors`)

  // ---- the other formats: what the core gives, and the content said not to be checked
  for (const format of ['firm', 'books', 'invoice']) {
    const dir = examplesOf(format)
    const set = json(path.join(dir, 'vectors.json'))
    const store = json(path.join(dir, set.trust))
    const ask = async (kid) => store.keys.find((k) => k.kid === kid) ?? null
    // a finding of the core: not one of the format, and not one of the common blocks, which read the content
    // content-not-checked is what this reader says of itself: the reference, which holds the rules of every format, never says it
    const core = (c) => !c.startsWith(`${format}-`) && c !== 'identifier-form' && c !== 'code-unknown' && c !== 'content-not-checked'
    for (const { file, expect } of set.vectors) {
      const bytes = readFileSync(path.join(dir, file))
      const mine = await reader.verify(new Uint8Array(bytes), ask, store.directories ?? [])
      const got = expectationOf(mine, core)
      // "valid" is the core's when no finding of the format itself makes the file invalid; when one does, the
      // container is sound and this reader, which does not read the content, must find it so
      const want = { ...expect, valid: !expect.findings.some((f) => f.level === 'error' && core(f.code)), findings: expect.findings.filter((f) => core(f.code)) }
      const problems = []
      if (!same(got, want)) problems.push(`the core of the vector says ${JSON.stringify(want)}`, `the reader says            ${JSON.stringify(got)}`)
      if (mine.format !== format || mine.content !== 'not-checked') problems.push(`format "${mine.format}", content "${mine.content}"`)
      const warned = mine.findings.filter((f) => f.code === 'content-not-checked' && f.level === 'warning').length
      if (warned !== 1) problems.push(`the warning content-not-checked is said ${warned} times`)
      say(problems.length === 0, `${file}: sealed ${mine.sealed}, integrity ${mine.integrity}, chain ${mine.chain}, origin ${mine.origin}; content not checked`, problems)
    }
  }

  // ---- a copy to share (the format .hr, section 10): what the page withholds, held to the example of the standard
  const hr = await server.ssrLoadModule('/src/lib/aos/hr.ts')
  const zip = await server.ssrLoadModule('/src/lib/aos/zip.ts')
  const whole = new Uint8Array(readFileSync(path.join(examples, 'nadir-oukaci-2032-by-month.hr')))
  const content = await hr.describeHr(whole)
  const months = content.segments[0].parts.flatMap((p) => p.months ?? [])
  say(same(months, ['2032-01', '2032-02', '2032-03', '2032-04', '2032-05', '2032-06']) && content.segments[0].inPost && content.segments[0].employer === 'SARL Atlas Conseil', `what the whole file holds: ${months.join(', ')}, in post`)
  const dropped = [...hr.keepMonths(content, ['2032-04', '2032-05', '2032-06']), { sequence: 1, path: 'parts/leave.json' }]
  const copied = await hr.withhold(whole, dropped)
  const mineEntries = [...(await zip.readZip(copied))]
  const theirEntries = [...(await zip.readZip(new Uint8Array(readFileSync(path.join(examples, 'nadir-oukaci-2032-by-month-last-three.hr')))))]
  const equal = mineEntries.length === theirEntries.length && mineEntries.every(([name, data], i) => name === theirEntries[i][0] && Buffer.from(data).equals(Buffer.from(theirEntries[i][1])))
  say(equal, `the copy of the last three months is the example of the standard, entry for entry (${mineEntries.length} entries)`)
  // what the page writes, the reference reads: its strict reader, then its verdict
  const theirs = judge(Buffer.from(copied), { trust })
  say(theirs.valid && theirs.sealed === 'all' && theirs.integrity === 'intact', `the reference reads the copy written by the page: valid ${theirs.valid}, sealed ${theirs.sealed}, integrity ${theirs.integrity}`)
  const shown = await hr.describeHr(copied)
  const withheld = shown.segments[0].parts.filter((p) => !p.there)
  say(withheld.length === 4 && withheld.every((p) => !p.months) && shown.segments[0].payslips.length === 3 && shown.segments[0].payslips[0].totals.net === '157527.50', `what the copy shows: 3 payslips, ${withheld.length} parts withheld, nothing said of them`)
  // a header or its seals are never withheld; a part by year that mixes months is not cut
  let refused = 0
  for (const p of ['segment.json', 'seals.json']) await hr.withhold(whole, [{ sequence: 1, path: p }]).catch(() => refused++)
  say(refused === 2, 'a header and its seals cannot be withheld')
  const byYear = await hr.describeHr(new Uint8Array(readFileSync(path.join(examples, 'nadir-oukaci-2026-parts-0.2.hr'))))
  let cut = null
  try {
    hr.keepMonths(byYear, [byYear.segments[0].parts.flatMap((p) => p.months ?? []).at(-1)])
  } catch (err) {
    cut = err
  }
  say(cut instanceof hr.ByYearError, `a part by year that holds a month to keep with others is not cut (${cut?.path})`)

  // ---- beyond the vectors: readings the vectors do not hold yet

  // without anyone to ask, the reader still answers on sealing, integrity and chain, and knows no origin
  const alone = await reader.verify(new Uint8Array(readFileSync(path.join(examples, 'nadir-oukaci-2028.hr'))))
  const expectedAlone = [true, 'all', 'intact', 'complete', 'unknown']
  const gotAlone = [alone.valid, alone.sealed, alone.integrity, alone.chain, alone.origin]
  say(same(gotAlone, expectedAlone), `nadir-oukaci-2028.hr without a directory: ${JSON.stringify(gotAlone)}`)

  // the person the page shows, read where each version of the identity part keeps it
  const mixed = await reader.verify(new Uint8Array(readFileSync(path.join(examples, 'nadir-oukaci-2028-parts-0.1-and-0.2.hr'))), lookup, trust.directories)
  const people = mixed.segments.map((s) => [s.person?.name, s.person?.birth])
  const expectedPeople = [['Nadir Oukaci', '1994-05-17'], ['Nadir Oukaci', '1994-05-17']]
  say(same(people, expectedPeople), `the person of each segment, parts 0.1 then 0.2: ${JSON.stringify(people)}`)

  // a part of a version this reader does not know: kept, read for what is recognised, and said
  const part = (name, value) => ({ path: `parts/${name}`, type: value.type, mediaType: 'application/json', data: Buffer.from(JSON.stringify(value, null, 2) + '\n', 'utf8') })
  const written = (parts) =>
    reference.append(null, {
      format: { id: 'hr', version: '0.2', profile: 'employee-file' },
      issuer: trust.keys[0].holder,
      createdAt: '2027-01-05T09:00:00Z',
      id: 'urn:uuid:5b1c2d3e-00b1-4a00-8000-000000000001',
      parts,
    })
  const unknownFile = written([
    part('identity.json', { type: 'hr.identity', version: '0.9', person: { familyName: 'Oukaci', givenNames: 'Nadir', birthDate: '1994-05-17' } }),
    part('employment.json', { type: 'hr.employment', version: '0.2' }),
  ])
  const unknown = await reader.verify(new Uint8Array(unknownFile))
  const gotUnknown = [unknown.valid, unknown.findings.map((f) => `${f.level} ${f.code} ${f.segment ?? ''} ${f.about ?? ''}`.trim()).sort(), unknown.segments[0]?.person?.birth]
  const expectedUnknown = [true, ['warning hr-version-unknown 1 parts/identity.json', 'warning unsealed 1'], '1994-05-17']
  say(same(gotUnknown, expectedUnknown), `a part of an unknown version: ${JSON.stringify(gotUnknown)}`)

  // a code a vocabulary that may grow does not hold: said, never refused; a code of the writer's own (x-…) is not
  // reported; the kinds of documents are a closed list in the parts 0.1, which the vocabulary does not judge
  for (const version of ['0.2', '0.1']) {
    const codes = written([
      part('identity.json', { type: 'hr.identity', version: '0.2', person: { familyName: 'Oukaci', givenNames: 'Nadir', birthDate: '1994-05-17' } }),
      part('employment.json', { type: 'hr.employment', version: '0.2' }),
      part('payroll/2027.json', { type: 'hr.payroll', version: '0.2', year: 2027, currency: 'DZD', payslips: [{ month: '2027-01', lines: [{ code: 'base-salary' }, { code: 'x-gamma-bonus' }, { code: 'night-shift-2031' }] }] }),
      part('documents.json', { type: 'hr.documents', version, documents: [{ kind: 'work-certificate', path: 'files/a.pdf' }, { kind: 'medal', path: 'files/b.pdf' }] }),
    ])
    const mine = await reader.verify(new Uint8Array(codes))
    const theirs = judge(codes, {})
    const about = mine.findings.filter((f) => f.code === 'code-unknown').map((f) => f.about)
    const expectedAbout = version === '0.2' ? ['parts/payroll/2027.json', 'parts/documents.json'] : ['parts/payroll/2027.json']
    const ok = mine.valid && same(about, expectedAbout) && same(expectationOf(mine), referenceExpectation(theirs))
    say(ok, `codes the vocabularies do not hold, documents ${version}: ${JSON.stringify(about)}`, ok ? [] : [`the reference says ${JSON.stringify(referenceExpectation(theirs))}`, `the reader says    ${JSON.stringify(expectationOf(mine))}`])
  }

  // a reader that believes no directory counts no receipt: the two witnessed files say so, their times are
  // declared, and the seal of the revoked key is then refused (formats/hr/README.md)
  for (const [name, expected] of [
    ['nadir-oukaci-2026-witnessed.hr', [true, 'known', ['warning witness-unknown 1'], ['declared']]],
    ['nadir-oukaci-2031-revoked-key-witnessed.hr', [false, 'refused', ['error origin-revoked 1', 'warning witness-unknown 1'], ['declared']]],
  ]) {
    const bytes = readFileSync(path.join(examples, name))
    const mine = await reader.verify(new Uint8Array(bytes), lookup)
    const theirs = judge(bytes, { trust: { keys: trust.keys } })
    const got = (r) => {
      const e = r === mine ? expectationOf(r) : referenceExpectation(r)
      return [e.valid, e.origin, e.findings.map((f) => `${f.level} ${f.code} ${f.segment ?? ''}`.trim()).sort(), e.segments.flatMap((s) => s.seals.map((x) => x.time))]
    }
    say(same(got(mine), expected) && same(got(mine), got(theirs)), `${name} without a believed directory: ${JSON.stringify(got(mine))}`)
  }

  // the version a header declares: two segments that say nothing of the seals before them are read when they
  // declare "0.1", which had no such statement, and refused when they declare "0.2", where it is required
  const { writeZip } = await source('zip.mjs')
  const { digest } = await source('seal.mjs')
  const twoSegments = (aos) => {
    const header = (sequence, previous) => Buffer.from(JSON.stringify({ aos, format: { id: 'aos-test', version: '0.1' }, sequence, id: `urn:uuid:5b1c2d3e-00a${sequence}-4a00-8000-000000000001`, createdAt: `202${5 + sequence}-06-30T15:00:00Z`, issuer: trust.keys[0].holder, previous, parts: [] }, null, 2) + '\n')
    const first = header(1, null)
    const second = header(2, { sequence: 1, digest: digest(first) })
    return new Uint8Array(writeZip([{ name: 'mimetype', data: Buffer.from('application/vnd.aos.aos-test+zip', 'ascii') }, { name: 'segments/0001/segment.json', data: first }, { name: 'segments/0002/segment.json', data: second }]))
  }
  for (const [aos, expected] of [['0.1', [true, 'none', 'unproven', 'complete', 'unknown']], ['0.2', [false, 'none', 'broken', 'complete', 'unknown']]]) {
    const mine = await reader.verify(twoSegments(aos), lookup, trust.directories)
    const theirs = reference.verify(Buffer.from(twoSegments(aos)), { trust })
    const got = [mine.valid, mine.sealed, mine.integrity, mine.chain, mine.origin]
    say(same(got, expected) && same(got, [theirs.valid, theirs.sealed, theirs.integrity, theirs.chain, theirs.origin]), `two segments declaring "${aos}" without "previous.sealing": ${JSON.stringify(got)}`)
  }
} finally {
  await server.close()
}
console.log(failed ? `\n${failed} check(s) fail, ${passed} pass` : `\n${passed} checks pass: the browser reader agrees with the vectors of the standard and with the reference`)
process.exit(failed ? 1 : 0)
