// Takes from the repository of the standard what the site states about it, so
// that nothing of it is typed by hand:
//
//   - the vocabularies whose codes the browser reader checks (src/lib/aos/vocab);
//   - the formats with their versions, the versions of the core and of the
//     seals, and what the reference tool prints for one published example
//     (src/generated/standard.ts), which the pages show.
//
// Run it when the standard changes; `pnpm check:examples` fails while a copy is
// stale.
//
//   pnpm sync:standard
//
// The repository of the standard is expected beside this one; AOS_STANDARD
// names another place.
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const web = path.resolve(import.meta.dirname, '..')
const standard = process.env.AOS_STANDARD ?? path.resolve(web, '..', '..', 'algeria-open-standard')

/** The copies kept by the reader, and the file of the standard each one follows. */
export const VOCABULARIES = {
  'hr-pay-elements.json': 'formats/hr/vocab/pay-elements.json',
  'hr-document-kinds.json': 'formats/hr/vocab/document-kinds.json',
}

/** The example the first page shows the reference tool reading, and the trust store it is read with. */
const EXAMPLE = { folder: 'formats/hr/examples', file: 'amine-benali-2026-witnessed.hr', trust: 'trust.json' }

export const STANDARD_DATA = path.join(web, 'src', 'generated', 'standard.ts')

/** What the pages state of the standard, read in its registries and from its reference tool. */
export function standardData(from = standard) {
  const json = (...p) => JSON.parse(readFileSync(path.join(from, ...p), 'utf8'))
  const reference = json('registry', 'implementations.json').implementations.find((i) => i.name === 'aos-reference')
  if (!reference) throw new Error('registry/implementations.json names no aos-reference')
  const formats = json('registry', 'formats.json').formats.map((f) => ({ id: f.id, extension: f.extension, version: f.version, status: f.status, title: f.title, path: f.path }))
  const output = execFileSync(process.execPath, [path.join(from, 'impl', 'js', 'src', 'cli.mjs'), 'verify', path.join(from, EXAMPLE.folder, EXAMPLE.file), '--trust', path.join(from, EXAMPLE.folder, EXAMPLE.trust)], { encoding: 'utf8' })
  // the tool names the file by the path it was given: the page shows its name alone
  const lines = output
    .replaceAll('\r', '')
    .split('\n')
    .map((line) => line.replace(/^.*[\\/](?=[^\\/]*\.hr:)/, ''))
  while (lines.at(-1) === '') lines.pop()
  return {
    core: reference.core,
    seals: reference.seals,
    formats,
    findings: json('registry', 'findings.json').codes.length,
    example: { command: `aos verify ${EXAMPLE.file} --trust ${EXAMPLE.trust}`, lines },
  }
}

export function standardSource(data) {
  return `// Written by scripts/sync-standard.mjs from the repository of the standard. Do not edit.
export interface StandardFormat {
  id: string
  extension: string
  version: string
  status: string
  title: { en: string; ar: string }
  path: string
}

export const standard: { core: string; seals: string; formats: StandardFormat[]; findings: number; example: { command: string; lines: string[] } } = ${JSON.stringify(data, null, 2)}
`
}

if (import.meta.filename === path.resolve(process.argv[1] ?? '')) {
  const to = path.join(web, 'src', 'lib', 'aos', 'vocab')
  mkdirSync(to, { recursive: true })
  for (const [copy, source] of Object.entries(VOCABULARIES)) {
    copyFileSync(path.join(standard, source), path.join(to, copy))
    console.log(`${source} -> src/lib/aos/vocab/${copy}`)
  }
  mkdirSync(path.dirname(STANDARD_DATA), { recursive: true })
  writeFileSync(STANDARD_DATA, standardSource(standardData()))
  console.log('registry and reference tool -> src/generated/standard.ts')
}
