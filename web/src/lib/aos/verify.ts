// Verifying an AOS file in the browser: the container, the parts, the seals,
// the chain, and who holds each key as far as the directory knows. It follows
// the reference implementation of the standard step for step (impl/js/src:
// container.mjs, seal.mjs, trust.mjs, hr.mjs) and must reach the same verdicts
// on the published examples (web/scripts/check-examples.mjs holds it to that).
//
// Since core 0.2 sealing is apart from the format: a segment may bear no seal.
// The report therefore never says a single "valid": it says how much of the
// file is sealed, and keeps integrity, chain and origin apart.

import { ContainerError, readZip, safePath } from './zip'

export const AOS_VERSION = '0.2'
/** The versions of the core this reader reads. A header of 0.1 is read by the same rules; it may lack "previous.sealing". */
const READABLE = ['0.1', '0.2']
/** What a segment says of the seals of the one before it, as its writer found them. */
const SEALINGS = ['sealed', 'unsealed', 'not-checked']
const DIGEST = /^sha-(256|384|512):[0-9a-f]+$/
const ALGORITHMS = ['EdDSA', 'ES256']
/** A date and time as the standard writes it: RFC 3339, in UTC, ending with Z. */
const UTC = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d+)?Z$/

/** The name repeated inside one object of a valid JSON text, or null (spec/core.md, 3.1: an object never holds a name twice). */
export function repeatedMember(text: string): string | null {
  const stack: (Set<string> | null)[] = []
  let expectName = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '"') {
      let j = i + 1
      while (text[j] !== '"') j += text[j] === '\\' ? 2 : 1
      if (expectName) {
        const name = JSON.parse(text.slice(i, j + 1)) as string
        const names = stack.at(-1)!
        if (names.has(name)) return name
        names.add(name)
        expectName = false
      }
      i = j
    } else if (c === '{') {
      stack.push(new Set())
      expectName = true
    } else if (c === '[') {
      stack.push(null)
      expectName = false
    } else if (c === '}' || c === ']') {
      stack.pop()
      expectName = false
    } else if (c === ',') expectName = stack.at(-1) !== null
  }
  return null
}

/** Parses JSON as the standard reads it: an object, with no member twice. Throws otherwise. */
function strict<T>(text: string): T {
  const value = JSON.parse(text) as T
  if (value === null || typeof value !== 'object' || Array.isArray(value) || repeatedMember(text) !== null) throw new Error('json')
  return value
}

export type Level = 'error' | 'warning'
export interface Finding {
  level: Level
  code: string
  segment?: number
  /** What the code is about: a path, a key holder, a segment number. */
  about?: string
}
export type PartState = 'intact' | 'altered' | 'withheld'
export type OriginStatus = 'trusted' | 'unknown-key' | 'holder-mismatch' | 'outside-validity' | 'revoked' | 'directory-unreachable'
export interface Identifier {
  scheme: string
  value: string
}
export interface Holder {
  name: string
  country?: string
  identifiers: Identifier[]
}
export interface TrustEntry {
  kid: string
  holder: Holder
  source?: string
  verification?: string
  validFrom?: string | null
  validUntil?: string | null
  revokedAt?: string | null
  revocationReason?: string | null
  holderClosedOn?: string | null
}
/** The state of a segment as to its seals: one of its issuer that verifies, none at all, or some that do not hold. */
export type Sealing = 'sealed' | 'unsealed' | 'invalid'
export interface SealReport {
  keyId: string | null
  algorithm: string | null
  kind: string
  role?: string
  valid: boolean
  why?: string
  origin?: { status: OriginStatus; entry?: TrustEntry }
}
export interface SegmentReport {
  sequence: number
  id?: string
  createdAt?: string
  issuer?: Holder
  producer?: { name: string; version?: string }
  format?: { id: string; version: string; profile?: string }
  chain?: 'first' | 'linked' | 'broken' | 'previous-missing'
  sealing: Sealing
  /** Under a seal: sealed, or followed without a break by a segment that is. That seal fixes it, without saying who wrote it. */
  covered: boolean
  seals: SealReport[]
  parts: { path: string; type: string; state: PartState; size: number }[]
  /** The person the segment is about, when the format is .hr and the identity was given. */
  person?: { name: string; birth?: string }
}
export interface Report {
  format?: string
  /** Well formed, and nothing in it contradicts anything. It says nothing of who wrote the file: an unsealed file can be valid. */
  valid: boolean
  /** How many of the segments bear a valid seal of their issuer. */
  sealed: 'all' | 'some' | 'none'
  /** intact: every segment is under a seal. unproven: nothing contradicts anything, but no seal covers at least one segment. */
  integrity: 'intact' | 'unproven' | 'broken'
  chain: 'complete' | 'incomplete' | 'broken'
  origin: 'known' | 'unknown' | 'refused'
  segments: SegmentReport[]
  findings: Finding[]
}

const b64u = (bytes: Uint8Array) => {
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}
const unb64u = (value: string) => {
  const s = atob(value.replaceAll('-', '+').replaceAll('_', '/'))
  const out = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i)
  return out
}
const utf8 = new TextDecoder()
const ascii = (s: string) => new TextEncoder().encode(s)
const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('')

async function digest(bytes: Uint8Array, algorithm = 'sha-256'): Promise<string> {
  return `${algorithm}:${hex(await crypto.subtle.digest(algorithm.toUpperCase(), bytes as BufferSource))}`
}

interface Jwk {
  kty?: string
  crv?: string
  x?: string
  y?: string
  d?: string
}
const algorithmOf = (jwk: Jwk) => (jwk.kty === 'OKP' && jwk.crv === 'Ed25519' ? 'EdDSA' : jwk.kty === 'EC' && jwk.crv === 'P-256' ? 'ES256' : null)

/** The identifier of a key: its JWK thumbprint (RFC 7638), SHA-256, base64url. */
export async function keyId(jwk: Jwk): Promise<string> {
  const canonical = jwk.kty === 'OKP' ? `{"crv":"${jwk.crv}","kty":"OKP","x":"${jwk.x}"}` : `{"crv":"${jwk.crv}","kty":"EC","x":"${jwk.x}","y":"${jwk.y}"}`
  return b64u(new Uint8Array(await crypto.subtle.digest('SHA-256', ascii(canonical))))
}

async function verifyJws(alg: string, jwk: Jwk, input: Uint8Array, signature: Uint8Array): Promise<boolean> {
  const pub = jwk.kty === 'OKP' ? { kty: 'OKP', crv: jwk.crv, x: jwk.x } : { kty: 'EC', crv: jwk.crv, x: jwk.x, y: jwk.y }
  if (alg === 'EdDSA') {
    const key = await crypto.subtle.importKey('jwk', pub, { name: 'Ed25519' }, false, ['verify'])
    return crypto.subtle.verify({ name: 'Ed25519' }, key, signature as BufferSource, input as BufferSource)
  }
  if (signature.length !== 64) return false
  const key = await crypto.subtle.importKey('jwk', pub, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
  return crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, signature as BufferSource, input as BufferSource)
}

/** The eight steps of spec/seal.md, section 4. */
async function checkSeal(payload: Uint8Array, entry: { protected?: string; signature?: string }): Promise<SealReport & { jwk?: Jwk }> {
  let header: { alg?: string; typ?: string; kid?: string; jwk?: Jwk; crit?: unknown; aosKind?: string; aosRole?: string }
  try {
    header = strict(utf8.decode(unb64u(entry.protected ?? '')))
  } catch {
    return { keyId: null, algorithm: null, kind: 'seal', valid: false, why: 'header' }
  }
  const out = { keyId: header.kid ?? null, algorithm: header.alg ?? null, kind: header.aosKind ?? 'seal', role: header.aosRole, jwk: header.jwk }
  if (header.typ !== 'aos-seal+jws') return { ...out, valid: false, why: 'type' }
  // a seal says what it is and in what capacity: nothing is assumed for it
  if ((header.aosKind !== 'seal' && header.aosKind !== 'signature') || typeof header.aosRole !== 'string' || header.aosRole === '') return { ...out, valid: false, why: 'kind' }
  if (!header.alg || !ALGORITHMS.includes(header.alg)) return { ...out, valid: false, why: 'algorithm' }
  if (header.crit) return { ...out, valid: false, why: 'critical' }
  if (!header.jwk || header.jwk.d) return { ...out, valid: false, why: 'key' }
  if (algorithmOf(header.jwk) !== header.alg) return { ...out, valid: false, why: 'algorithm-key' }
  try {
    if ((await keyId(header.jwk)) !== header.kid) return { ...out, valid: false, why: 'key-id' }
    const input = ascii(`${entry.protected}.${b64u(payload)}`)
    const ok = await verifyJws(header.alg, header.jwk, input, unb64u(entry.signature ?? ''))
    return ok ? { ...out, valid: true } : { ...out, valid: false, why: 'signature' }
  } catch {
    return { ...out, valid: false, why: 'signature' }
  }
}

// two identifiers are the same number when their schemes are equal and their values are, spaces and case set aside
const bare = (v: unknown) => String(v).replace(/\s+/g, '').toUpperCase()
const same = (a: Identifier, b: Identifier) => a.scheme === b.scheme && bare(a.value) === bare(b.value)

/** Is this key the issuer's, and was it valid on the date the segment gives? (impl/js/src/trust.mjs) */
export function resolve(entry: TrustEntry | null, issuer: Holder, createdAt: string): { status: OriginStatus; entry?: TrustEntry } {
  if (!entry) return { status: 'unknown-key' }
  const claimed = issuer.identifiers ?? []
  const known = entry.holder?.identifiers ?? []
  const shared = claimed.filter((c) => known.some((k) => same(c, k)))
  const conflict = claimed.some((c) => known.some((k) => k.scheme === c.scheme && !same(c, k)))
  if (shared.length === 0 || conflict) return { status: 'holder-mismatch', entry }
  const at = Date.parse(createdAt)
  if (entry.revokedAt && at >= Date.parse(entry.revokedAt)) return { status: 'revoked', entry }
  if ((entry.validFrom && at < Date.parse(entry.validFrom)) || (entry.validUntil && at > Date.parse(entry.validUntil))) return { status: 'outside-validity', entry }
  return { status: 'trusted', entry }
}

/** Looks a key up. Returns its entry, null when the source does not know it, or throws when the source cannot be reached. */
export type Lookup = (kid: string) => Promise<TrustEntry | null>

/**
 * A lookup in the key directory of this site. The answer is a JWS sealed by
 * the directory: it is checked against the directory's own key before it is
 * believed, so that nothing between the directory and this page can change it.
 */
export function directoryLookup(): Lookup {
  let own: Promise<{ kid: string; jwk: Jwk }> | null = null
  const cache = new Map<string, Promise<TrustEntry | null>>()
  return (kid) => {
    const kept = cache.get(kid)
    if (kept) return kept
    const asked = (async () => {
      own ??= fetch('/.well-known/aos/directory-key.json').then((r) => {
        if (!r.ok) throw new Error('directory')
        return r.json()
      })
      const res = await fetch(`/keys/${encodeURIComponent(kid)}.json`)
      if (res.status === 404) return null
      if (!res.ok) throw new Error('directory')
      const jws = (await res.json()) as { payload: string; signatures: { protected: string; signature: string }[] }
      const key = await own
      const sig = jws.signatures?.[0]
      const header = JSON.parse(utf8.decode(unb64u(sig.protected))) as { alg: string; typ: string; kid: string }
      if (header.typ !== 'aos-directory+jws' || header.alg !== 'EdDSA' || header.kid !== key.kid) throw new Error('directory')
      const ok = await verifyJws('EdDSA', key.jwk, ascii(`${sig.protected}.${jws.payload}`), unb64u(sig.signature))
      if (!ok) throw new Error('directory')
      return JSON.parse(utf8.decode(unb64u(jws.payload))) as TrustEntry
    })()
    cache.set(kid, asked)
    return asked
  }
}

// letters and digits of any script, without accents or marks, without case: a name in Arabic stays a name
const squash = (v: unknown) =>
  String(v ?? '')
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '')

interface Header {
  aos: string
  format: { id: string; version: string; profile?: string }
  sequence: number
  id: string
  createdAt: string
  issuer: Holder
  producer?: { name: string; version?: string }
  previous: { sequence: number; digest: string; sealing?: string } | null
  parts: { path: string; type: string; size: number; digest: string }[]
}

function readHeader(bytes: Uint8Array | undefined, sequence: number): { header?: Header; problems: string[] } {
  if (!bytes) return { problems: ['missing'] }
  let header: Header
  try {
    header = strict(utf8.decode(bytes))
  } catch {
    return { problems: ['not-json'] }
  }
  const problems: string[] = []
  const need = (ok: unknown, what: string) => ok || problems.push(what)
  need(READABLE.includes(header.aos), 'aos')
  need(typeof header.format?.id === 'string' && typeof header.format?.version === 'string', 'format')
  need(header.sequence === sequence, 'sequence')
  need(typeof header.id === 'string' && header.id.length > 0, 'id')
  need(typeof header.createdAt === 'string' && UTC.test(header.createdAt), 'createdAt')
  need(typeof header.issuer?.name === 'string' && Array.isArray(header.issuer?.identifiers), 'issuer')
  need(header.previous === null || (Number.isInteger(header.previous?.sequence) && DIGEST.test(header.previous?.digest ?? '')), 'previous')
  // since 0.2 a segment says whether the one before it bore a seal: without that, a seal could be removed unnoticed
  const said = header.previous?.sealing
  if (header.previous) need(said === undefined ? header.aos === '0.1' : SEALINGS.includes(said), 'previous-sealing')
  const seen = new Set<string>()
  if (!Array.isArray(header.parts)) problems.push('parts')
  else
    for (const p of header.parts) {
      need(typeof p?.path === 'string' && safePath(p.path) && /^(parts|files)\//.test(p.path) && !seen.has(p.path), 'part-path')
      seen.add(p?.path)
      need(typeof p?.type === 'string' && Number.isInteger(p?.size) && DIGEST.test(p?.digest ?? ''), 'part')
    }
  return { header, problems }
}

type Entry = { protected?: string; signature?: string }
/** The seals file of a segment, read without judging the seals: absent (the segment is unsealed), its entries, or malformed. An empty list is malformed. */
function readSeals(bytes: Uint8Array | undefined): { present: false } | { present: true; entries: Entry[] } | { present: true; problem: string } {
  if (!bytes) return { present: false }
  const text = utf8.decode(bytes)
  let list: unknown
  try {
    list = (JSON.parse(text) as { signatures?: unknown } | null)?.signatures
  } catch {
    return { present: true, problem: 'not-json' }
  }
  if (repeatedMember(text) !== null) return { present: true, problem: 'member-twice' }
  if (!Array.isArray(list) || list.length === 0) return { present: true, problem: 'no-seal-listed' }
  if (!list.every((e) => e !== null && typeof e === 'object' && typeof e.protected === 'string' && typeof e.signature === 'string')) return { present: true, problem: 'entry' }
  return { present: true, entries: list as Entry[] }
}

/** Verifies a file. `lookup` says who holds a key; without it the verdict is on sealing, integrity and chain alone. */
export async function verify(bytes: Uint8Array, lookup?: Lookup): Promise<Report> {
  const findings: Finding[] = []
  const note = (level: Level, code: string, segment?: number, about?: string) => findings.push({ level, code, ...(segment ? { segment } : {}), ...(about ? { about } : {}) })
  const bad = (code: string, about?: string): Report => ({ valid: false, sealed: 'none', integrity: 'broken', chain: 'broken', origin: 'unknown', segments: [], findings: [{ level: 'error', code, about }] })

  let files: Map<string, Uint8Array>
  try {
    files = await readZip(bytes)
  } catch (err) {
    if (err instanceof ContainerError) return bad('container', err.message)
    throw err
  }
  const [first] = files.keys()
  if (first !== 'mimetype') return bad('container', 'the first entry must be "mimetype"')
  const type = utf8.decode(files.get('mimetype'))
  const m = /^application\/vnd\.aos\.([a-z][a-z0-9-]*)\+zip$/.exec(type)
  if (!m) return bad('not-aos')
  const format = m[1]
  const dirs = new Map<number, Map<string, Uint8Array>>()
  for (const [name, data] of files) {
    if (name === 'mimetype') continue
    const s = /^segments\/(\d{4})\/(.+)$/.exec(name)
    if (!s) return bad('container', `unexpected entry: ${name}`)
    const sequence = Number(s[1])
    if (!dirs.has(sequence)) dirs.set(sequence, new Map())
    dirs.get(sequence)!.set(s[2], data)
  }
  if (dirs.size === 0) return bad('container', 'the file holds no segment')

  const segments: SegmentReport[] = []
  let before: { sequence: number; bytes: Uint8Array; createdAt: string; sealing: Sealing } | null = null
  let subject: { nin: string | null; civil: string; sequence: number } | null = null
  for (const sequence of [...dirs.keys()].sort((a, b) => a - b)) {
    const own = dirs.get(sequence)!
    const headerBytes = own.get('segment.json')
    const { header, problems } = readHeader(headerBytes, sequence)
    const out: SegmentReport = { sequence, sealing: own.has('seals.json') ? 'invalid' : 'unsealed', covered: false, seals: [], parts: [] }
    segments.push(out)
    if (!header || !headerBytes || problems.length) {
      for (const p of problems) note('error', 'header', sequence, p)
      before = null
      continue
    }
    Object.assign(out, { id: header.id, createdAt: header.createdAt, issuer: header.issuer, producer: header.producer, format: header.format })
    if (header.format.id !== format) note('error', 'format', sequence)

    const listed = new Set(header.parts.map((p) => p.path))
    for (const name of own.keys()) if (name !== 'segment.json' && name !== 'seals.json' && !listed.has(name)) note('error', 'unlisted-file', sequence, name)
    for (const p of header.parts) {
      const data = own.get(p.path)
      const state: PartState = !data ? 'withheld' : data.length === p.size && (await digest(data, p.digest.split(':')[0])) === p.digest ? 'intact' : 'altered'
      out.parts.push({ path: p.path, type: p.type, state, size: p.size })
      if (state === 'altered') note('error', 'part-altered', sequence, p.path)
    }

    // the seals: none is a state, said plainly; some that do not hold is an error
    const seals = readSeals(own.get('seals.json'))
    if (!seals.present) note('warning', 'unsealed', sequence)
    else if ('problem' in seals) note('error', 'seals-malformed', sequence, seals.problem)
    for (const entry of seals.present && 'entries' in seals ? seals.entries : []) {
      const info = await checkSeal(headerBytes, entry)
      const seal: SealReport = { keyId: info.keyId, algorithm: info.algorithm, kind: info.kind, role: info.role, valid: info.valid, why: info.why }
      if (!info.valid) note('error', 'seal-invalid', sequence, info.why)
      else if (lookup && info.keyId) {
        try {
          seal.origin = resolve(await lookup(info.keyId), header.issuer, header.createdAt)
        } catch {
          seal.origin = { status: 'directory-unreachable' }
        }
        const who = seal.origin.entry?.holder?.name
        if (seal.origin.status === 'unknown-key' || seal.origin.status === 'directory-unreachable') note('warning', `origin-${seal.origin.status}`, sequence)
        else if (seal.origin.status !== 'trusted') note('error', `origin-${seal.origin.status}`, sequence, who)
        else if (seal.origin.entry?.revokedAt) note('warning', 'origin-note', sequence)
      } else if (!lookup) seal.origin = { status: 'unknown-key' }
      out.seals.push(seal)
    }
    if (seals.present && 'entries' in seals) {
      const ofIssuer = out.seals.some((x) => x.valid && x.kind === 'seal' && x.role === 'issuer')
      if (!ofIssuer) note('error', 'no-issuer-seal', sequence)
      if (ofIssuer && out.seals.every((x) => x.valid)) out.sealing = 'sealed'
    }

    if (header.previous === null) {
      out.chain = 'first'
      if (sequence !== 1) note('error', 'chain', sequence)
    } else if (!before) {
      out.chain = 'previous-missing'
      note('warning', 'chain-incomplete', sequence, String(header.previous.sequence))
    } else if (header.previous.sequence !== before.sequence || header.previous.digest !== (await digest(before.bytes, header.previous.digest.split(':')[0]))) {
      out.chain = 'broken'
      note('error', 'chain', sequence, String(before.sequence))
    } else {
      out.chain = 'linked'
      // what this segment says of the seals of the one before it, against what is there now
      const said = header.previous.sealing
      if ((said === 'sealed' || said === 'not-checked') && before.sealing === 'unsealed') note('error', 'seal-removed', before.sequence, String(sequence))
      else if (said === 'unsealed' && before.sealing !== 'unsealed') note('warning', 'sealed-later', before.sequence, String(sequence))
    }
    if (before && Date.parse(header.createdAt) < Date.parse(before.createdAt)) note('warning', 'chain-dates', sequence, String(before.sequence))
    before = { sequence, bytes: headerBytes, createdAt: header.createdAt, sealing: out.sealing }

    // the rules of the format .hr: the parts every segment must list, and one person for the whole file
    if (format === 'hr') {
      for (const required of ['hr.identity', 'hr.employment']) if (!header.parts.some((p) => p.type === required)) note('error', 'hr-part-missing', sequence, required)
      const part = header.parts.find((p) => p.type === 'hr.identity')
      const data = part && own.get(part.path)
      if (part && !data) note('warning', 'hr-identity-withheld', sequence)
      if (data) {
        try {
          const person = JSON.parse(utf8.decode(data)).person ?? {}
          const nin = (person.identifiers ?? []).find((i: Identifier) => i.scheme === 'dz:nin')?.value
          const keys = { nin: nin ? squash(nin) : null, civil: `${squash(person.familyName)}|${squash(person.givenNames)}|${person.birth?.date ?? ''}`, sequence }
          out.person = { name: [person.givenNames, person.familyName].filter(Boolean).join(' '), birth: person.birth?.date }
          if (subject && !(subject.nin && keys.nin ? subject.nin === keys.nin : subject.civil === keys.civil)) note('error', 'hr-subject', sequence, String(subject.sequence))
          subject ??= keys
        } catch {
          note('error', 'hr-identity', sequence)
        }
      }
    }
  }

  // a segment is under a seal when it is sealed, or when a later one that follows it is
  for (let i = segments.length - 1; i >= 0; i--) {
    const next = segments[i + 1]
    segments[i].covered = segments[i].sealing === 'sealed' || Boolean(next && next.chain === 'linked' && next.covered)
  }
  const errors = findings.filter((f) => f.level === 'error')
  const integrityCodes = ['container', 'header', 'format', 'unlisted-file', 'part-altered', 'seals-malformed', 'seal-invalid', 'no-issuer-seal', 'seal-removed']
  const count = segments.filter((s) => s.sealing === 'sealed').length
  return {
    format,
    valid: errors.length === 0,
    sealed: count === segments.length ? 'all' : count > 0 ? 'some' : 'none',
    integrity: errors.some((f) => integrityCodes.includes(f.code)) ? 'broken' : segments.every((s) => s.covered) ? 'intact' : 'unproven',
    chain: errors.some((f) => f.code === 'chain') ? 'broken' : findings.some((f) => f.code === 'chain-incomplete') ? 'incomplete' : 'complete',
    origin: segments.length > 0 && segments.every((s) => s.seals.some((x) => x.valid && x.origin?.status === 'trusted')) ? 'known' : errors.some((f) => f.code.startsWith('origin-')) ? 'refused' : 'unknown',
    segments,
    findings,
  }
}
