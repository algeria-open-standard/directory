// What an employee file (.hr) holds, and a copy of it to share, in the
// browser. The file is read on the page and goes nowhere.
//
// A copy to share (the format .hr, section 10): the holder of a file may give
// it without some of its parts. The seals stay valid, since they cover the
// digests of the parts and not the parts; no key is needed. Of a part that was
// withheld only its path and its type are known, as the sealed header keeps
// them: nothing is said of what it held.

import hrDocumentKinds from './vocab/hr-document-kinds.json'
import hrPayElements from './vocab/hr-pay-elements.json'
import { ContainerError, readZip, writeZip } from './zip'

type Labels = Record<string, Record<string, string>>
const labelsOf = (vocabulary: { codes: { code: string; label: Record<string, string> }[] }): Labels => Object.fromEntries(vocabulary.codes.map((c) => [c.code, c.label]))
const PAY_LABELS = labelsOf(hrPayElements)
const KIND_LABELS = labelsOf(hrDocumentKinds)

/** One line of a payslip: the label as printed, and the label the vocabulary of the standard gives its code. */
export interface PayLine {
  code: string
  codeLabel?: Record<string, string>
  label: string
  kind: string
  base?: string
  rate?: string
  quantity?: string
  amount: string
}
export interface PayTotals {
  gross?: string
  contributoryBase?: string
  employeeContributions?: string
  taxableBase?: string
  incomeTax?: string
  net?: string
  employerContributions?: string
}
export interface Payslip {
  part: string
  month: string
  paidOn?: string
  daysWorked?: number
  hoursWorked?: number
  currency: string
  lines: PayLine[]
  totals: PayTotals
}
/** One part of a segment, as its header lists it. `there` is false for a part the holder withheld. */
export interface HrPart {
  path: string
  type: string
  there: boolean
  months?: string[]
  byMonth?: boolean
  /** A part in JSON that bears a salt: once withheld, no guess of what it holds can be confirmed (AOS Core, 3.4). */
  salted?: boolean
  document?: { kind: string; kindLabel?: Record<string, string>; title: string; issuedOn?: string }
}
export interface HrSegment {
  sequence: number
  employer: string
  inPost: boolean
  parts: HrPart[]
  payslips: Payslip[]
}
export interface HrContent {
  segments: HrSegment[]
}
export interface Drop {
  sequence: number
  path: string
}

const utf8 = new TextDecoder()
type Json = Record<string, unknown>
const object = (v: unknown): Json | null => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : null)
const parse = (bytes: Uint8Array | undefined): Json | null => {
  if (!bytes) return null
  try {
    return object(JSON.parse(utf8.decode(bytes)))
  } catch {
    return null
  }
}
const text = (v: unknown): string => (typeof v === 'string' ? v : '')
/** A decimal or a number of a part, as a text: shown as it is written. */
const figure = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : typeof v === 'number' ? String(v) : undefined)
const count = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)

function payslipsOf(path: string, part: Json): { slips: Payslip[]; months: string[]; byMonth: boolean } {
  const slips: Payslip[] = []
  const months = new Set<string>()
  for (const item of Array.isArray(part.payslips) ? part.payslips : []) {
    const slip = object(item)
    // the parts 0.1 named the month "period"
    const month = text(slip?.month) || text(slip?.period)
    if (!slip || !month) continue
    const totals = object(slip.totals) ?? {}
    slips.push({
      part: path,
      month,
      paidOn: text(slip.paidOn) || undefined,
      daysWorked: count(slip.daysWorked),
      hoursWorked: count(slip.hoursWorked),
      currency: text(part.currency),
      lines: (Array.isArray(slip.lines) ? slip.lines : []).flatMap((raw) => {
        const line = object(raw)
        if (!line) return []
        const code = text(line.code)
        return [{ code, codeLabel: PAY_LABELS[code], label: text(line.label), kind: text(line.kind), base: figure(line.base), rate: figure(line.rate), quantity: figure(line.quantity), amount: figure(line.amount) ?? '' }]
      }),
      totals: {
        gross: figure(totals.gross),
        contributoryBase: figure(totals.contributoryBase),
        employeeContributions: figure(totals.employeeContributions),
        taxableBase: figure(totals.taxableBase),
        incomeTax: figure(totals.incomeTax),
        net: figure(totals.net),
        employerContributions: figure(totals.employerContributions),
      },
    })
    months.add(month)
  }
  return { slips, months: [...months].sort(), byMonth: typeof part.month === 'string' }
}

/** The segments of an archive, in order: for each, its files by the name they have inside it. */
function segmentsOf(files: Map<string, Uint8Array>): Map<number, Map<string, Uint8Array>> {
  const dirs = new Map<number, Map<string, Uint8Array>>()
  for (const [name, data] of files) {
    const s = /^segments\/(\d{4})\/(.+)$/.exec(name)
    if (!s) continue
    const sequence = Number(s[1])
    if (!dirs.has(sequence)) dirs.set(sequence, new Map())
    dirs.get(sequence)!.set(s[2], data)
  }
  return new Map([...dirs].sort((a, b) => a[0] - b[0]))
}

/** Says what a .hr file holds; null for a file that is not a readable .hr file. */
export async function describeHr(bytes: Uint8Array): Promise<HrContent | null> {
  let files: Map<string, Uint8Array>
  try {
    files = await readZip(bytes)
  } catch {
    return null
  }
  if (utf8.decode(files.get('mimetype') ?? new Uint8Array()) !== 'application/vnd.aos.hr+zip') return null
  const out: HrContent = { segments: [] }
  for (const [sequence, own] of segmentsOf(files)) {
    const header = parse(own.get('segment.json'))
    const listed = Array.isArray(header?.parts) ? header.parts.map(object).filter((p): p is Json => p !== null && typeof p.path === 'string' && typeof p.type === 'string') : null
    if (!header || !listed) continue
    const segment: HrSegment = { sequence, employer: text(object(header.issuer)?.name), inPost: false, parts: [], payslips: [] }
    // what the documents part says of each attached file, when it is there
    const documents = new Map<string, NonNullable<HrPart['document']>>()
    for (const p of listed) {
      if (p.type !== 'hr.documents') continue
      const list = parse(own.get(p.path as string))?.documents
      for (const item of Array.isArray(list) ? list : []) {
        const d = object(item)
        if (!d || typeof d.path !== 'string') continue
        const kind = text(d.kind)
        documents.set(d.path, { kind, kindLabel: KIND_LABELS[kind], title: text(d.title), issuedOn: text(d.issuedOn) || undefined })
      }
    }
    for (const p of listed) {
      const path = p.path as string
      const type = p.type as string
      const raw = own.get(path)
      const part: HrPart = { path, type, there: raw !== undefined, document: documents.get(path) }
      const value = type === 'file' ? null : parse(raw)
      if (value) part.salted = typeof value.salt === 'string' && value.salt !== ''
      if (value && type === 'hr.payroll') {
        const { slips, months, byMonth } = payslipsOf(path, value)
        part.months = months
        part.byMonth = byMonth
        segment.payslips.push(...slips)
      }
      if (value && type === 'hr.employment') {
        const name = text(object(value.employer)?.name)
        if (name) segment.employer = name
        // 0.2 keeps the span in period; 0.1 in hiredOn and leftOn
        const period = object(value.period)
        segment.inPost = period ? period.to === null : 'hiredOn' in value && (value.leftOn === null || value.leftOn === undefined)
      }
      segment.parts.push(part)
    }
    segment.payslips.sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : 0))
    out.segments.push(segment)
  }
  return out
}

/**
 * Gives a copy of a file without the parts named. The header of a segment and
 * its seals cannot be withheld, and are copied byte for byte; so is every
 * part that stays. The file given is not changed.
 */
export async function withhold(bytes: Uint8Array, drop: Drop[]): Promise<Uint8Array> {
  const files = await readZip(bytes)
  const gone = new Set(drop.map((d) => `segments/${String(d.sequence).padStart(4, '0')}/${d.path}`))
  for (const name of gone) {
    if (/^segments\/\d{4}\/(segment|seals)\.json$/.test(name)) throw new ContainerError('a header or its seals cannot be withheld')
    if (!files.has(name)) throw new ContainerError(`${name} is not in the file`)
  }
  return writeZip([...files].filter(([name]) => !gone.has(name)).map(([name, data]) => ({ name, data })))
}

/**
 * What to withhold so that, of the payslips of a file, only those of the given
 * months stay (keepMonths of the reference implementation). A part that holds
 * one of those months together with others cannot be cut: it throws a
 * ByYearError naming it.
 */
export class ByYearError extends Error {
  path: string
  months: string[]
  constructor(path: string, months: string[]) {
    super(`${path} holds ${months.join(', ')} together`)
    this.path = path
    this.months = months
  }
}
export function keepMonths(content: HrContent, months: string[]): Drop[] {
  const keep = new Set(months)
  const drop: Drop[] = []
  for (const s of content.segments) {
    for (const p of s.parts) {
      if (p.type !== 'hr.payroll' || !p.there) continue
      const held = p.months ?? []
      const wanted = held.filter((m) => keep.has(m))
      if (wanted.length === 0) drop.push({ sequence: s.sequence, path: p.path })
      else if (wanted.length < held.length) throw new ByYearError(p.path, held)
    }
  }
  return drop
}
