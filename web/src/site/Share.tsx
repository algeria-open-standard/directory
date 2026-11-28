import { CircleCheck, CircleX, FileOutput, FileUp, LoaderCircle, RotateCcw, ShieldCheck, TriangleAlert } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import { Link, useLocation } from 'react-router-dom'

import { Weave } from '@/design/motifs'
import { Button, Notice, Status, cx } from '@/design/ui'
import type { Key } from '@/i18n/en'
import { describeHr, withhold, type Drop, type HrContent, type HrPart, type HrSegment } from '@/lib/aos/hr'
import { believedDirectories, directoryLookup, verify, type Report } from '@/lib/aos/verify'
import { useI18n } from '@/lib/i18n'

import { Payslips, useMonthName, usePartName } from './Payslips'

/*
 * A copy to share (the format .hr, section 10). The holder of a file may give
 * it without some of its parts: the seals stay valid, no key is needed, and
 * the employer is not involved. The person ticks what the copy keeps; the rest
 * is withheld; the copy is read again before it is saved. Everything happens
 * on the page: the file does not leave the browser, and the file that was
 * opened is never changed.
 */

const MAX = 512 * 1024 * 1024
const id = (sequence: number, path: string) => `${sequence}|${path}`
/** The kinds of attached documents that speak of salary: one of them may give away months that are withheld beside it. */
const SPEAKS_OF_PAY = ['salary-statement', 'payslip']
const all = (hr: HrContent | null) => new Set((hr?.segments ?? []).flatMap((s) => s.parts.filter((p) => p.there).map((p) => id(s.sequence, p.path))))
const stateOf = (report: Report) => (!report.valid ? 'invalid' : report.sealed === 'all' ? 'sealed' : report.sealed === 'some' ? 'partly' : 'unsealed')
const TONE = { sealed: 'ok', partly: 'pending', unsealed: 'pending', invalid: 'alert' } as const

/** The segment of the most recent employer whose payslips are there, and its months in order. */
function latestPay(segments: HrSegment[]): { segment: HrSegment; months: string[] } | null {
  for (let i = segments.length - 1; i >= 0; i--) {
    const months = [...new Set(segments[i].parts.filter((p) => p.there && p.type === 'hr.payroll').flatMap((p) => p.months ?? []))].sort()
    if (months.length > 0) return { segment: segments[i], months }
  }
  return null
}

function save(name: string, bytes: Uint8Array) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/vnd.aos.hr+zip' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}
const copyName = (name: string) => name.replace(/(\.[^.]+)?$/, (ext) => `-copy${ext || '.hr'}`)

interface Opened {
  name: string
  bytes: Uint8Array
  hr: HrContent | null
  report: Report
}

export default function Share() {
  const { t, lang } = useI18n()
  const monthName = useMonthName()
  const partName = usePartName()
  const location = useLocation()
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const [busy, setBusy] = useState(false)
  const [reading, setReading] = useState('')
  const [file, setFile] = useState<Opened | null>(null)
  const [kept, setKept] = useState<Set<string>>(new Set())
  const [copy, setCopy] = useState<Opened | null>(null)
  const [saved, setSaved] = useState(false)
  const [problem, setProblem] = useState<Key | null>(null)
  // a quick choice that a part written by year stands in the way of: the part, and the months it holds together
  const [uncut, setUncut] = useState<{ path: string; months: string[] } | null>(null)

  const judge = async (bytes: Uint8Array) => verify(bytes, directoryLookup(), await believedDirectories(window.location.host))

  async function open(name: string, bytes: Uint8Array) {
    setFile(null)
    setCopy(null)
    setProblem(null)
    setUncut(null)
    setSaved(false)
    if (bytes.length > MAX) return setProblem('verify.tooLarge')
    if (!('DecompressionStream' in window) || !('CompressionStream' in window) || !crypto?.subtle) return setProblem('verify.oldBrowser')
    setBusy(true)
    setReading(name)
    try {
      const hr = await describeHr(bytes)
      setFile({ name, bytes, hr, report: await judge(bytes) })
      // the whole file to begin with: the person takes away what they do not give
      setKept(all(hr))
    } catch {
      setProblem('verify.failed')
    } finally {
      setBusy(false)
    }
  }
  const read = async (f: File | undefined) => f && open(f.name, new Uint8Array(await f.arrayBuffer()))
  // a file that was just verified comes with the page: it is not asked for a second time
  const given = (location.state as { name?: string; bytes?: Uint8Array } | null) ?? null
  useEffect(() => {
    if (given?.name && given.bytes) queueMicrotask(() => void open(given.name!, given.bytes!))
    // once, when the page opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const drop = (e: DragEvent) => {
    e.preventDefault()
    setOver(false)
    void read(e.dataTransfer.files[0])
  }
  const reset = () => {
    setFile(null)
    setCopy(null)
    setProblem(null)
    setUncut(null)
    if (input.current) input.current.value = ''
  }

  const segments = useMemo(() => file?.hr?.segments ?? [], [file])
  const there = useMemo(() => segments.flatMap((s) => s.parts.filter((p) => p.there).map((p) => ({ s, p }))), [segments])
  const latest = latestPay(segments)
  const toggle = (key: string) => {
    setUncut(null)
    setKept((was) => {
      const next = new Set(was)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }
  /** The last months of the most recent employer: its identity, its employment, those payslips and what is attached; of the earlier employers, the identity alone. */
  const lastMonths = (count: number) => {
    if (!latest) return
    const wanted = new Set(latest.months.slice(-count))
    const next = new Set<string>()
    for (const { s, p } of there) {
      const key = id(s.sequence, p.path)
      if (p.type === 'hr.identity') next.add(key)
      if (s.sequence !== latest.segment.sequence) continue
      if (p.type === 'hr.employment' || p.type === 'hr.documents' || p.type === 'file') next.add(key)
      if (p.type === 'hr.payroll') {
        const held = p.months ?? []
        const inside = held.filter((m) => wanted.has(m))
        // a part given whole: kept when every month it holds is asked for, and said when it mixes them
        if (inside.length === held.length && held.length > 0) next.add(key)
        else if (inside.length > 0) return setUncut({ path: p.path, months: held })
      }
    }
    setUncut(null)
    setKept(next)
  }
  const dropped: Drop[] = there.filter(({ s, p }) => !kept.has(id(s.sequence, p.path))).map(({ s, p }) => ({ sequence: s.sequence, path: p.path }))

  async function prepare() {
    if (!file) return
    setBusy(true)
    setProblem(null)
    try {
      const bytes = await withhold(file.bytes, dropped)
      // the copy is read again, as anyone who receives it will read it
      setCopy({ name: copyName(file.name), bytes, hr: await describeHr(bytes), report: await judge(bytes) })
      setSaved(false)
      window.scrollTo({ top: 0 })
    } catch {
      setProblem('share.failed')
    } finally {
      setBusy(false)
    }
  }

  const head = (
    <>
      <h1 className="text-[clamp(2.2rem,5vw,3.6rem)]">{t('share.title')}</h1>
      <p className="mt-4 max-w-2xl text-lg text-ink-2">{t('share.lead')}</p>
    </>
  )
  const another = (
    <Button variant="outline" size="small" onClick={reset}>
      <RotateCcw aria-hidden="true" />
      {t('share.another')}
    </Button>
  )
  const named = (opened: Opened) => (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="min-w-0 truncate">
        <code className="text-[0.95rem] font-medium">{opened.name}</code>
        <Status tone={TONE[stateOf(opened.report)]} className="ms-3">
          {t(`verify.state.${stateOf(opened.report)}` as Key)}
        </Status>
      </p>
      {another}
    </div>
  )

  return (
    <div className="relative isolate">
      <Weave className="absolute inset-x-0 top-0 -z-10 h-[34rem] rtl:-scale-x-100" opacity={0.45} fade="linear-gradient(to bottom, black, transparent)" />
      <div className="wrap max-w-4xl pt-10 pb-8 lg:pt-16">
        {head}
        {!file && (
          <div
            onDragOver={(e) => {
              e.preventDefault()
              setOver(true)
            }}
            onDragLeave={() => setOver(false)}
            onDrop={drop}
            className={cx('mt-10 grid place-items-center rounded-(--radius-card) border-2 border-dashed bg-white/80 px-6 py-16 text-center transition-colors', over ? 'border-forest bg-forest-pale/50' : 'border-ink/20')}
          >
            {busy ? <LoaderCircle className="size-10 animate-spin text-forest" aria-hidden="true" /> : <FileUp className="size-10 text-forest" aria-hidden="true" />}
            <p className="mt-4 font-display text-2xl">{busy ? t('share.reading', { name: reading }) : t('share.drop')}</p>
            <p className="mt-1 text-ink-3">{t('verify.drop.hint')}</p>
            <input ref={input} id="file" type="file" accept=".hr,application/zip" className="sr-only" onChange={(e) => void read(e.target.files?.[0])} />
            <Button className="mt-6" disabled={busy} onClick={() => input.current?.click()}>
              <FileOutput aria-hidden="true" />
              {t('verify.choose')}
            </Button>
            <p className="mt-6 flex items-center gap-2 text-sm text-ink-3">
              <ShieldCheck className="size-4 text-forest" aria-hidden="true" />
              {t('share.nokey')}
            </p>
          </div>
        )}
        {problem && (
          <Notice tone="alert" icon={TriangleAlert} className="mt-6" title={t(problem)}>
            {t(`${problem}.fix` as Key)}
          </Notice>
        )}
      </div>

      {/* only an employee file that holds together has a copy to share here */}
      {file && (!file.hr || segments.length === 0 || !file.report.valid) && (
        <div className="wrap max-w-4xl pb-10">
          {named(file)}
          <Notice tone={file.hr ? 'alert' : 'pending'} icon={file.hr ? CircleX : TriangleAlert} className="mt-5" title={t(file.hr ? 'share.invalid' : 'share.nothr')}>
            {t(file.hr ? 'share.invalid.fix' : 'share.nothr.fix')}{' '}
            <Link to="/verify" viewTransition className="link font-medium">
              {t('nav.verify')}
            </Link>
          </Notice>
        </div>
      )}

      {/* ---- the copy, read again ---- */}
      {file && copy && (
        <div className="wrap max-w-4xl pb-10" aria-live="polite">
          {named(copy)}
          <div className="rise mt-5 grid gap-5 rounded-(--radius-card) border border-forest/30 bg-white p-6 shadow-(--shadow-card)">
            <div>
              <Status tone="ok" icon={CircleCheck} className="!text-lg">
                {t('share.done')}
              </Status>
              <p className="mt-2 text-ink-2">{t('share.done.text', { verdict: t(`verify.state.${stateOf(copy.report)}` as Key) })}</p>
            </div>
            <ul className="divide-y divide-paper-3 border-y border-paper-3 text-sm text-ink-2">
              <li className="py-2.5">{t('share.conclude.1')}</li>
              <li className="py-2.5">{t('share.conclude.2')}</li>
              <li className="py-2.5">{t('share.conclude.3')}</li>
            </ul>
            <div className="flex flex-wrap items-center gap-3">
              <Button onClick={() => (save(copy.name, copy.bytes), setSaved(true))}>{t('share.save')}</Button>
              <Button variant="outline" onClick={() => setCopy(null)}>
                {t('share.change')}
              </Button>
              {saved && (
                <Status tone="ok" icon={CircleCheck}>
                  {t('action.saved')}
                </Status>
              )}
            </div>
          </div>
          {copy.hr && <Payslips hr={copy.hr} report={copy.report} />}
        </div>
      )}

      {/* ---- the choice ---- */}
      {file && !copy && file.hr && segments.length > 0 && file.report.valid && (
        <div className="wrap max-w-4xl pb-10">
          {named(file)}
          <p className="mt-5 text-ink-2">{t('share.choose.lead')}</p>
          <div className="mt-6 grid items-start gap-10 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.75fr)]">
            <div className="grid gap-8">
              {latest && (
                <div>
                  <p className="text-sm font-medium">
                    <bdi>{t('share.quick', { employer: latest.segment.employer })}</bdi>
                  </p>
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {([3, 6, 12] as const)
                      .filter((n) => n <= latest.months.length)
                      .map((n) => (
                        <Button key={n} size="small" variant="outline" onClick={() => lastMonths(n)}>
                          {t(`share.quick.last.${n}`)}
                        </Button>
                      ))}
                    <Button size="small" variant="quiet" onClick={() => (setUncut(null), setKept(all(file.hr)))}>
                      {t('share.quick.all')}
                    </Button>
                  </div>
                  {uncut && (
                    <Notice tone="pending" icon={TriangleAlert} title={t('share.uncut')} className="mt-4">
                      {t('share.uncut.text', { path: uncut.path, months: uncut.months.map(monthName).join(t('pay.and')) })}
                    </Notice>
                  )}
                </div>
              )}
              {segments.map((s) => (
                <SegmentChoice key={s.sequence} segment={s} kept={kept} toggle={toggle} lang={lang} monthName={monthName} partName={partName} />
              ))}
            </div>
            <Summary segments={segments} kept={kept} total={there.length} dropped={dropped.length} unsalted={there.filter(({ s, p }) => p.type !== 'file' && !p.salted && !kept.has(id(s.sequence, p.path))).length} busy={busy} prepare={() => void prepare()} />
          </div>
        </div>
      )}
    </div>
  )
}

function SegmentChoice({ segment: s, kept, toggle, lang, monthName, partName }: { segment: HrSegment; kept: Set<string>; toggle: (key: string) => void; lang: string; monthName: (m: string) => string; partName: (type: string) => string }) {
  const { t } = useI18n()
  const KNOWN = ['hr.identity', 'hr.employment', 'hr.payroll', 'hr.leave', 'hr.documents', 'file']
  const here = s.parts.filter((p) => p.there)
  const gone = s.parts.filter((p) => !p.there)
  const group = (types: string[]) => here.filter((p) => types.includes(p.type))
  const some = here.filter((p) => kept.has(id(s.sequence, p.path)))
  const noIdentity = some.length > 0 && here.some((p) => p.type === 'hr.identity') && !some.some((p) => p.type === 'hr.identity')
  const noEmployment = some.some((p) => p.type === 'hr.payroll') && here.some((p) => p.type === 'hr.employment') && !some.some((p) => p.type === 'hr.employment')
  const others = [...group(['hr.leave', 'hr.documents', 'file']), ...here.filter((p) => !KNOWN.includes(p.type))]
  const tick = (p: HrPart, label: string, hint?: string) => {
    const key = id(s.sequence, p.path)
    return (
      <label key={key} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 py-2.5">
        <input type="checkbox" checked={kept.has(key)} onChange={() => toggle(key)} className="mt-1 size-4 accent-forest" data-part={key} />
        <span className="min-w-0">
          <span className="block font-medium">
            <bdi>{label}</bdi>
          </span>
          {hint && <span className="block text-sm text-ink-3">{hint}</span>}
        </span>
      </label>
    )
  }
  const label = (p: HrPart): [string, string?] => {
    if (p.type === 'hr.identity') return [partName(p.type), t('share.hint.identity')]
    if (p.type === 'hr.employment') return [partName(p.type), t('share.hint.employment')]
    if (p.type === 'hr.documents') return [partName(p.type), t('share.hint.documents')]
    if (p.type === 'file') return [p.document?.title || p.path, p.document ? (p.document.kindLabel?.[lang] ?? p.document.kindLabel?.en ?? p.document.kind) : t('part.file')]
    return KNOWN.includes(p.type) ? [partName(p.type)] : [p.path, p.type]
  }
  return (
    <section className="border-t-2 border-ink pt-4" data-segment={s.sequence}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-6">
        <h2 className="text-xl">
          <bdi>{s.employer}</bdi>
        </h2>
        <p className="text-sm text-ink-3">
          {t('verify.segment', { n: s.sequence })}
          {s.inPost && <span className="ms-3">{t('share.inpost')}</span>}
        </p>
      </div>
      <div className="mt-3 divide-y divide-paper-3 border-y border-paper-3">{group(['hr.identity', 'hr.employment']).map((p) => tick(p, ...label(p)))}</div>
      {group(['hr.payroll']).length > 0 && (
        <>
          <p className="mt-5 text-sm font-medium text-ink-2">{t('share.payslips')}</p>
          <div className="mt-1.5 grid gap-x-8 border-y border-paper-3 sm:grid-cols-2">
            {group(['hr.payroll']).map((p) => {
              const months = p.months ?? []
              // a part by month is one month; a part by year is given whole, and says which months it holds
              return months.length === 1 ? tick(p, monthName(months[0])) : tick(p, months.length > 0 ? months.map(monthName).join(t('pay.and')) : p.path, months.length > 1 ? t('share.hint.byyear') : undefined)
            })}
          </div>
        </>
      )}
      {others.length > 0 && (
        <>
          <p className="mt-5 text-sm font-medium text-ink-2">{t('share.other')}</p>
          <div className="mt-1.5 divide-y divide-paper-3 border-y border-paper-3">{others.map((p) => tick(p, ...label(p)))}</div>
        </>
      )}
      {gone.length > 0 && (
        <p className="mt-3 text-sm text-ink-3">
          {t('share.gone', { count: gone.length })} <code>{gone.map((p) => p.path).join('  ')}</code>
        </p>
      )}
      {noIdentity && <p className="mt-3 text-sm text-honey">{t('share.note.identity')}</p>}
      {noEmployment && <p className="mt-3 text-sm text-honey">{t('share.note.employment')}</p>}
      {some.length === 0 && <p className="mt-3 text-sm text-ink-3">{t('share.note.nothing')}</p>}
    </section>
  )
}

function Summary({ segments, kept, total, dropped, unsalted, busy, prepare }: { segments: HrSegment[]; kept: Set<string>; total: number; dropped: number; unsalted: number; busy: boolean; prepare: () => void }) {
  const { t } = useI18n()
  // an attached document that speaks of salary, kept while payslips of its segment are withheld
  const telling = segments.flatMap((s) => {
    const hides = s.parts.some((p) => p.type === 'hr.payroll' && !(p.there && kept.has(id(s.sequence, p.path))))
    return hides ? s.parts.filter((p) => p.there && kept.has(id(s.sequence, p.path)) && p.type === 'file' && (!p.document || SPEAKS_OF_PAY.includes(p.document.kind))) : []
  })
  const nothing = total - dropped === 0
  return (
    <div className="grid gap-5 lg:sticky lg:top-24">
      <dl className="divide-y divide-paper-3 border-y border-paper-3 text-[0.95rem]">
        <div className="flex items-baseline justify-between gap-4 py-2.5">
          <dt className="text-ink-3">{t('share.count.kept')}</dt>
          <dd className="font-medium" data-count="kept">
            {total - dropped}
          </dd>
        </div>
        <div className="flex items-baseline justify-between gap-4 py-2.5">
          <dt className="text-ink-3">{t('share.count.withheld')}</dt>
          <dd className="font-medium" data-count="withheld">
            {dropped}
          </dd>
        </div>
      </dl>
      {telling.length > 0 && (
        <Notice tone="pending" title={t('share.telling')}>
          {t('share.telling.text')}
          <ul className="mt-2 grid gap-1">
            {telling.map((p) => (
              <li key={p.path} className="font-medium">
                <bdi>{p.document?.title || p.path}</bdi>
              </li>
            ))}
          </ul>
        </Notice>
      )}
      <p className="text-sm text-ink-3">{t('share.shows')}</p>
      {unsalted > 0 && (
        <p className="text-sm text-honey" data-note="unsalted">
          {t('share.unsalted', { count: unsalted })}
        </p>
      )}
      <div>
        <Button size="large" onClick={prepare} busy={busy} disabled={nothing || dropped === 0}>
          {t('share.submit')}
        </Button>
        {(nothing || dropped === 0) && <p className="mt-2 text-sm text-ink-3">{t(nothing ? 'share.none.kept' : 'share.none.withheld')}</p>}
      </div>
    </div>
  )
}
