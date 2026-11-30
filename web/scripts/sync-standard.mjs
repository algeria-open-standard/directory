// Takes from the repository of the standard what the site states about it, so
// that nothing of it is typed by hand:
//
//   - the vocabularies whose codes the browser reader checks (src/lib/aos/vocab);
//   - the formats with their versions, the versions of the core and of the
//     seals, one published example (an invoice) as the file holds it, and
//     what the reference tool prints for that same file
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
import { pathToFileURL } from 'node:url'

const web = path.resolve(import.meta.dirname, '..')
const standard = process.env.AOS_STANDARD ?? path.resolve(web, '..', '..', 'algeria-open-standard')

/** The copies kept by the reader, and the file of the standard each one follows. */
export const VOCABULARIES = {
  'hr-pay-elements.json': 'formats/hr/vocab/pay-elements.json',
  'hr-document-kinds.json': 'formats/hr/vocab/document-kinds.json',
}

/** The example the first page draws and shows the reference tool reading, and the trust store it is read with. */
const EXAMPLE = { folder: 'formats/invoice/examples', file: 'ATL-2026-0042.invoice', trust: 'trust.json' }

export const STANDARD_DATA = path.join(web, 'src', 'generated', 'standard.ts')

/** What the first page draws of the example: the invoice as its one part holds it, the digest of that part, and the key that sealed it. */
async function exampleInvoice(from) {
  const source = (name) => import(pathToFileURL(path.join(from, 'impl', 'js', 'src', name)).href)
  const { readZip } = await source('zip.mjs')
  const { sealFingerprint } = await source('witness.mjs')
  const files = readZip(readFileSync(path.join(from, EXAMPLE.folder, EXAMPLE.file)))
  const read = (name) => JSON.parse(files.get(name).toString('utf8'))
  const doc = read('segments/0001/parts/document.json')
  const header = read('segments/0001/segment.json')
  const part = header.parts.find((p) => p.path === 'parts/document.json')
  const [signed] = read('segments/0001/seals.json').signatures
  const seal = JSON.parse(Buffer.from(signed.protected, 'base64url').toString('utf8'))
  const id = (p, scheme) => p.identifiers.find((i) => i.scheme === scheme)?.value ?? ''
  const party = ({ party: p }) => ({ name: p.name, nameAr: p.nameAr, nif: id(p, 'dz:nif'), rc: id(p, 'dz:rc'), commune: p.address.commune, communeAr: p.address.communeAr })
  return {
    file: EXAMPLE.file,
    number: doc.number,
    issuedOn: doc.issuedOn,
    seller: party(doc.seller),
    buyer: party(doc.buyer),
    lines: doc.lines.map((l) => ({ designation: l.designation, designationAr: l.designationAr, quantity: l.quantity, unitPrice: l.unitPrice, amount: l.amount })),
    vatRate: doc.taxes[0].rate,
    totals: { excludingTax: doc.totals.excludingTax, tax: doc.totals.tax, includingTax: doc.totals.includingTax },
    digest: part.digest,
    key: seal.kid,
    // the file opened up, for the part of the first page that shows how it is made
    anatomy: {
      mediaType: files.get('mimetype').toString('ascii'),
      entries: [...files].map(([name, data]) => ({ name, size: data.length })),
      header: { aos: header.aos, format: header.format, sequence: header.sequence, createdAt: header.createdAt, issuer: header.issuer.name, previous: header.previous, part: { path: part.path, size: part.size, digest: part.digest } },
      // the protected header of the seal, without the public key it carries
      seal: { alg: seal.alg, typ: seal.typ, kid: seal.kid, aosKind: seal.aosKind, aosRole: seal.aosRole },
      signature: signed.signature,
      fingerprint: sealFingerprint(signed),
    },
  }
}

/** What the pages state of the standard, read in its registries, in one of its examples and from its reference tool. */
export async function standardData(from = standard) {
  const json = (...p) => JSON.parse(readFileSync(path.join(from, ...p), 'utf8'))
  const reference = json('registry', 'implementations.json').implementations.find((i) => i.name === 'aos-reference')
  if (!reference) throw new Error('registry/implementations.json names no aos-reference')
  const formats = json('registry', 'formats.json').formats.map((f) => ({ id: f.id, extension: f.extension, version: f.version, status: f.status, title: f.title, path: f.path }))
  const output = execFileSync(process.execPath, [path.join(from, 'impl', 'js', 'src', 'cli.mjs'), 'verify', path.join(from, EXAMPLE.folder, EXAMPLE.file), '--trust', path.join(from, EXAMPLE.folder, EXAMPLE.trust)], { encoding: 'utf8' })
  // the tool names the file by the path it was given: the page shows its name alone
  const lines = output
    .replaceAll('\r', '')
    .split('\n')
    .map((line) => line.replace(/^.*[\\/](?=[^\\/]*\.[a-z]+:)/, ''))
  while (lines.at(-1) === '') lines.pop()
  return {
    core: reference.core,
    seals: reference.seals,
    formats,
    findings: json('registry', 'findings.json').codes.length,
    // the example files the formats publish, each with the verdict a conforming reader gives of it
    examples: formats.reduce((count, f) => count + json(f.path, 'examples', 'vectors.json').vectors.length, 0),
    example: { command: `aos verify ${EXAMPLE.file} --trust ${EXAMPLE.trust}`, lines },
    invoice: await exampleInvoice(from),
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

export interface StandardParty {
  name: string
  nameAr: string
  nif: string
  rc: string
  commune: string
  communeAr: string
}

/** One published example, as its file holds it: an invoice, the digest of its part and the key that sealed it. */
export interface StandardInvoice {
  file: string
  number: string
  issuedOn: string
  seller: StandardParty
  buyer: StandardParty
  lines: { designation: string; designationAr: string; quantity: string; unitPrice: string; amount: string }[]
  vatRate: string
  totals: { excludingTax: string; tax: string; includingTax: string }
  digest: string
  key: string
  anatomy: StandardAnatomy
}

/** The same example opened up: what the archive holds, the header of its segment, its seal and the fingerprint of that seal. */
export interface StandardAnatomy {
  mediaType: string
  entries: { name: string; size: number }[]
  header: { aos: string; format: { id: string; version: string; profile?: string }; sequence: number; createdAt: string; issuer: string; previous: unknown; part: { path: string; size: number; digest: string } }
  seal: { alg: string; typ: string; kid: string; aosKind: string; aosRole: string }
  signature: string
  fingerprint: string
}

export const standard: { core: string; seals: string; formats: StandardFormat[]; findings: number; examples: number; example: { command: string; lines: string[] }; invoice: StandardInvoice } = ${JSON.stringify(data, null, 2)}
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
  writeFileSync(STANDARD_DATA, standardSource(await standardData()))
  console.log('registry, example and reference tool -> src/generated/standard.ts')
}
