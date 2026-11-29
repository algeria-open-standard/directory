import { CalendarCheck, CalendarClock, CircleCheck, CircleDashed, CircleHelp, CircleMinus, CircleX, EyeOff, FileCheck2, FileOutput, FileUp, Fingerprint, Link2, LoaderCircle, Printer, RotateCcw, ShieldCheck, TriangleAlert } from 'lucide-react'
import { useRef, useState, type DragEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'

import { khatamPath } from '@/design/motifs'
import { Notice, Button, cx, Status, type Tone } from '@/design/ui'
import type { Key } from '@/i18n/en'
import { describeHr, type HrContent } from '@/lib/aos/hr'
import { believedDirectories, directoryLookup, verify, type Finding, type Report, type SegmentReport } from '@/lib/aos/verify'
import { useDates, useI18n } from '@/lib/i18n'

import { Payslips } from './Payslips'

/*
 * Verifying a file, on the page. The file is read by the browser and goes
 * nowhere: only the identifiers of the keys that sealed it are asked of the
 * directory, to learn who holds them.
 *
 * The page never says a bare "valid". A file is sealed, partly sealed, not
 * sealed or invalid, and each segment shows its own state: of a segment
 * without a seal, nothing proves who wrote it or that it was not changed.
 *
 * Each seal has a time: witnessed by the directory, when its receipt lies
 * beside the seal, or only declared by whoever sealed. A key that was revoked
 * is believed for a witnessed seal alone.
 */

const MAX = 512 * 1024 * 1024

type Answer = [tone: Tone, icon: typeof CircleCheck, label: Key]
const INTEGRITY: Record<Report['integrity'], Answer> = { intact: ['ok', CircleCheck, 'answer.intact'], unproven: ['pending', CircleDashed, 'answer.unproven'], broken: ['alert', CircleX, 'answer.broken'] }
const CHAIN: Record<Report['chain'], Answer> = { complete: ['ok', CircleCheck, 'answer.complete'], incomplete: ['pending', CircleDashed, 'answer.incomplete'], broken: ['alert', CircleX, 'answer.broken.chain'] }
const ORIGIN: Record<Report['origin'], Answer> = { known: ['ok', CircleCheck, 'answer.known'], unknown: ['pending', CircleHelp, 'answer.unknown'], refused: ['alert', CircleX, 'answer.refused'] }

/** What the page says of the whole file, in one line and one colour: never "valid" alone. */
type State = 'sealed' | 'partly' | 'unsealed' | 'invalid'
const stateOf = (report: Report): State => (!report.valid ? 'invalid' : report.sealed === 'all' ? 'sealed' : report.sealed === 'some' ? 'partly' : 'unsealed')
const STATE: Record<State, { band: string; edge: string; icon: typeof CircleCheck }> = {
  sealed: { band: 'bg-forest text-paper', edge: 'border-forest/30', icon: CircleCheck },
  partly: { band: 'bg-honey text-white', edge: 'border-honey/40', icon: CircleDashed },
  unsealed: { band: 'bg-ink-2 text-paper', edge: 'border-ink/25', icon: CircleMinus },
  invalid: { band: 'bg-wax text-white', edge: 'border-wax/40', icon: CircleX },
}

function Verdict({ icon: Icon, title, question, answer }: { icon: typeof ShieldCheck; title: string; question: string; answer: Answer }) {
  const { t } = useI18n()
  const [tone, mark, label] = answer
  return (
    <div className="bg-white p-6 print:px-5 print:py-3">
      <p className="flex items-center gap-2 text-sm text-ink-3">
        <Icon className="size-4" aria-hidden="true" />
        {title}
      </p>
      <Status tone={tone} icon={mark} className="mt-2 !text-lead [&_svg]:!size-5.5">
        {t(label)}
      </Status>
      <p className="mt-2 text-sm text-ink-3 print:hidden">{question}</p>
    </div>
  )
}

/** A finding in words: what was found, and what it means for who reads the file. */
function useFindingText() {
  const { t } = useI18n()
  return (f: Finding) => {
    // some findings say why in what they are about: the sentence is then its own
    const precise = `finding.${f.code}.${f.about ?? ''}` as Key
    if (f.about && t(precise) !== precise) return t(precise)
    const key = `finding.${f.code}` as Key
    const text = t(key, { about: f.about ?? '' })
    return text === key ? `${f.code}${f.about ? ` (${f.about})` : ''}` : text
  }
}

function Segment({ segment, last, brief }: { segment: SegmentReport; last: boolean; brief?: boolean }) {
  const { t } = useI18n()
  const dates = useDates()
  const seal = segment.seals.find((s) => s.kind === 'seal' && s.role === 'issuer') ?? segment.seals[0]
  const sealed = segment.sealing === 'sealed'
  const unsealed = segment.sealing === 'unsealed'
  const origin = seal?.origin
  const time = seal?.valid ? seal.time : undefined
  const withheld = segment.parts.filter((p) => p.state === 'withheld').length
  const partType = (type: string) => {
    const key = `part.${type}` as Key
    const text = t(key)
    return text === key ? type : text
  }
  return (
    <li className="relative grid grid-cols-[3.5rem_minmax(0,1fr)] gap-x-4 sm:grid-cols-[4.5rem_minmax(0,1fr)] sm:gap-x-6">
      {/* the seal, and the chain down to the next one */}
      <div className="relative flex justify-center">
        {!last && <span className="absolute top-14 bottom-0 w-px border-s border-dashed border-brass sm:top-16" aria-hidden="true" />}
        {/* red wax where a seal holds, an empty place where none was set, a struck one where it does not hold */}
        <span className={cx('relative grid size-13 place-items-center rounded-full sm:size-16', sealed ? 'bg-wax shadow-(--shadow-seal)' : unsealed ? 'border border-dashed border-ink/25 bg-paper' : 'bg-wax-pale ring-1 ring-wax/40')} title={t(sealed ? 'verify.sealed' : unsealed ? 'verify.unsealed' : 'verify.seal.invalid')}>
          <svg viewBox="0 0 64 64" className="size-full" aria-hidden="true">
            <path d={khatamPath(32, 32, 20)} fill="none" stroke={sealed ? '#fff' : unsealed ? 'var(--color-ink-3)' : 'var(--color-wax)'} strokeOpacity={unsealed ? 0.35 : 0.9} strokeWidth="2.2" strokeLinejoin="round" strokeDasharray={unsealed ? '3 4' : undefined} />
            {sealed && <path d={khatamPath(32, 32, 9, Math.PI / 8)} fill="#fff" fillOpacity="0.9" />}
          </svg>
        </span>
      </div>
      <article className={cx('card min-w-0 p-5 sm:p-6 print:p-4', !last && 'mb-6')}>
        <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <div className="min-w-0">
            <p className="text-sm text-ink-3">
              {t('verify.segment', { n: segment.sequence })}
              {segment.createdAt && <bdi className="ms-2 inline-block">{dates.day(segment.createdAt)}</bdi>}
            </p>
            <h3 className="mt-0.5 truncate text-lead" dir="auto">
              {segment.issuer?.name ?? t('verify.unreadable')}
            </h3>
          </div>
          {segment.producer && (
            <p className="text-sm text-ink-3" dir="ltr">
              {segment.producer.name}
            </p>
          )}
        </header>
        {segment.person && (
          <p className="mt-2 text-ink-2" dir="auto">
            {t('verify.about', { name: segment.person.name })}
          </p>
        )}
        <dl className="mt-4 grid gap-x-8 gap-y-3 border-t border-paper-3 pt-4 sm:grid-cols-2 [&>div]:min-w-0">
          <div>
            <dt className="text-sm text-ink-3">{t('verify.seal')}</dt>
            <dd className="mt-0.5">
              <Status tone={sealed ? 'ok' : unsealed ? 'neutral' : 'alert'} icon={sealed ? CircleCheck : unsealed ? CircleMinus : CircleX}>
                {t(sealed ? 'verify.seal.valid' : unsealed ? 'verify.seal.none' : 'verify.seal.invalid')}
              </Status>
              {seal?.keyId && <code className="mt-1 block truncate text-sm text-ink-3">{seal.keyId}</code>}
              {unsealed && (
                <p className="mt-1 text-sm text-ink-2">
                  {t('verify.seal.none.text')}
                  {segment.covered && <span className="text-ink-3"> {t('verify.seal.covered')}</span>}
                </p>
              )}
            </dd>
          </div>
          <div>
            <dt className="text-sm text-ink-3">{t('answer.origin')}</dt>
            <dd className="mt-0.5">
              {unsealed ? (
                <Status tone="neutral" icon={CircleMinus}>
                  {t('verify.origin.none')}
                </Status>
              ) : origin?.status === 'trusted' ? (
                <>
                  <Status tone="ok" icon={CircleCheck}>
                    {t('verify.origin.directory')}
                  </Status>
                  <p className="mt-1 text-sm text-ink-2" dir="auto">
                    {origin.entry?.holder.name}
                    {origin.entry?.verification && <span className="text-ink-3">, {t(`verification.${origin.entry.verification}` as Key)}</span>}
                  </p>
                  {origin.entry?.holderClosedOn && <p className="text-sm text-ink-3">{t('verify.origin.closed', { date: dates.day(origin.entry.holderClosedOn) })}</p>}
                  {origin.note && <p className="mt-1 text-sm text-ink-3">{t(`verify.origin.note.${origin.note}` as Key, { date: dates.day(origin.note === 'revoked-since' ? origin.entry?.revokedAt : origin.entry?.validUntil) })}</p>}
                </>
              ) : origin?.status === 'unknown-key' || !origin ? (
                <Status tone="pending" icon={CircleHelp} className="!items-start !whitespace-normal [&_svg]:mt-0.5">
                  {t('verify.origin.unknown')}
                </Status>
              ) : origin.status === 'directory-unreachable' ? (
                <Status tone="pending" icon={TriangleAlert} className="!items-start !whitespace-normal [&_svg]:mt-0.5">
                  {t('verify.origin.unreachable')}
                </Status>
              ) : (
                <Status tone="alert" icon={CircleX} className="!items-start !whitespace-normal [&_svg]:mt-0.5">
                  {t((origin.status === 'revoked' && time?.status === 'proven' ? 'verify.origin.revoked.after' : `verify.origin.${origin.status}`) as Key, { name: origin.entry?.holder.name ?? '', date: dates.day(origin.entry?.revokedAt) })}
                </Status>
              )}
            </dd>
          </div>
          {time && (
            <div className="sm:col-span-2">
              <dt className="text-sm text-ink-3">{t('verify.time')}</dt>
              <dd className="mt-0.5">
                {time.status === 'proven' ? (
                  <>
                    <Status tone="ok" icon={CalendarCheck} className="!items-start !whitespace-normal [&_svg]:mt-0.5">
                      {t('verify.time.proven', { date: dates.moment(time.at) })}
                    </Status>
                    {time.log && <p className="mt-1 text-sm text-ink-3">{t('verify.time.log', { seq: time.log.seq })}</p>}
                  </>
                ) : (
                  <Status tone="neutral" icon={CalendarClock} className="!items-start !whitespace-normal [&_svg]:mt-0.5">
                    {t('verify.time.declared')}
                  </Status>
                )}
              </dd>
            </div>
          )}
        </dl>
        <div className="mt-4 border-t border-paper-3 pt-4">
          <p className="text-sm text-ink-3">
            {t('verify.parts', { count: segment.parts.length })}
            {withheld > 0 && <span>, {t('verify.parts.withheld', { count: withheld })}</span>}
          </p>
          {/* on paper, when the payslips follow, the count above is enough: what was withheld is listed under them */}
          <ul className={cx('mt-2 grid grid-cols-[minmax(0,1fr)] gap-1.5 print:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] print:gap-x-10', brief && 'print:hidden')}>
            {segment.parts.map((p) => (
              <li key={p.path} className="flex items-center justify-between gap-4 text-base">
                <span className="min-w-0">
                  <span className="block truncate">{partType(p.type)}</span>
                  <code className="block truncate text-sm text-ink-3">{p.path}</code>
                </span>
                <Status tone={p.state === 'intact' ? 'ok' : p.state === 'withheld' ? 'neutral' : 'alert'} icon={p.state === 'intact' ? CircleCheck : p.state === 'withheld' ? EyeOff : CircleX} className="shrink-0">
                  {t(`part.state.${p.state}` as Key)}
                </Status>
              </li>
            ))}
          </ul>
        </div>
      </article>
    </li>
  )
}

export default function Verify() {
  const { t } = useI18n()
  const findingText = useFindingText()
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const [busy, setBusy] = useState(false)
  const [file, setFile] = useState<{ name: string; size: number } | null>(null)
  const [report, setReport] = useState<Report | null>(null)
  // what an employee file says, shown under its verdict; and its bytes, kept on the page for a copy to share
  const [hr, setHr] = useState<HrContent | null>(null)
  const [bytes, setBytes] = useState<Uint8Array | null>(null)
  const [printedAt, setPrintedAt] = useState('')
  const navigate = useNavigate()
  const dates = useDates()
  const [problem, setProblem] = useState<Key | null>(null)

  async function read(f: File | undefined) {
    if (!f) return
    setReport(null)
    setHr(null)
    setBytes(null)
    setProblem(null)
    if (f.size > MAX) return setProblem('verify.tooLarge')
    if (!('DecompressionStream' in window) || !crypto?.subtle) return setProblem('verify.oldBrowser')
    setBusy(true)
    setFile({ name: f.name, size: f.size })
    try {
      // the receipts believed are those of the directory of this site, known by the key it publishes
      const data = new Uint8Array(await f.arrayBuffer())
      const judged = await verify(data, directoryLookup(), await believedDirectories(window.location.host))
      setHr(judged.format === 'hr' ? await describeHr(data) : null)
      setBytes(data)
      setPrintedAt(new Date().toISOString())
      setReport(judged)
    } catch {
      setProblem('verify.failed')
    } finally {
      setBusy(false)
    }
  }
  const drop = (e: DragEvent) => {
    e.preventDefault()
    setOver(false)
    void read(e.dataTransfer.files[0])
  }
  const reset = () => {
    setReport(null)
    setHr(null)
    setBytes(null)
    setFile(null)
    setProblem(null)
    if (input.current) input.current.value = ''
  }

  const notAos = report?.findings.some((f) => f.code === 'not-aos' || f.code === 'container')
  // the name of the format, or a plain word for one this page was not told of
  const formatName = (format: string) => {
    const key = `verify.format.${format}` as Key
    return t(key) === key ? t('verify.format.other') : t(key)
  }
  const errors = report?.findings.filter((f) => f.level === 'error') ?? []
  const warnings = report?.findings.filter((f) => f.level === 'warning' && f.code !== 'content-not-checked') ?? []
  const state = report ? stateOf(report) : 'invalid'
  const StateIcon = STATE[state].icon

  return (
    <div className="relative isolate">
      <div className="wrap max-w-4xl pt-10 pb-8 lg:pt-16">
        <h1 className="text-title">{t('verify.title')}</h1>
        <p className={cx('mt-4 max-w-2xl text-lead text-ink-2', report && 'print:hidden')}>{t('verify.lead')}</p>

        {!report && (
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
            <p className="mt-4 font-display text-heading">{busy ? t('verify.reading', { name: file?.name ?? '' }) : t('verify.drop')}</p>
            <p className="mt-1 text-ink-3">{t('verify.drop.hint')}</p>
            <input ref={input} id="file" type="file" accept=".hr,.firm,.books,.invoice,application/zip" className="sr-only" onChange={(e) => void read(e.target.files?.[0])} />
            <Button className="mt-6" disabled={busy} onClick={() => input.current?.click()}>
              <FileCheck2 aria-hidden="true" />
              {t('verify.choose')}
            </Button>
          </div>
        )}
        {!report && (
          <ul className="mt-5 grid gap-1.5 text-sm text-ink-2">
            <li>{t('verify.private')}</li>
            <li>{t('verify.scope')}</li>
            <li>
              {t('tools.share.text')}{' '}
              <Link to="/share" viewTransition className="link font-medium text-forest">
                {t('share.fromVerify')}
              </Link>
            </li>
          </ul>
        )}
        {problem && (
          <Notice tone="alert" icon={TriangleAlert} className="mt-6" title={t(problem)}>
            {t(`${problem}.fix` as Key)}
          </Notice>
        )}
      </div>

      {report && (
        <div className="wrap max-w-4xl pb-10" aria-live="polite">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="min-w-0 truncate">
              <code className="text-base font-medium">{file?.name}</code>
              {report.format && !notAos && <span className="ms-3 text-sm text-ink-3">{formatName(report.format)}</span>}
            </p>
            <div className="flex flex-wrap gap-2 print:hidden">
              {!notAos && (
                <Button variant="outline" size="small" onClick={() => window.print()}>
                  <Printer aria-hidden="true" />
                  {t('pay.print')}
                </Button>
              )}
              <Button variant="outline" size="small" onClick={reset}>
                <RotateCcw aria-hidden="true" />
                {t('verify.another')}
              </Button>
            </div>
          </div>

          {notAos ? (
            <Notice tone="alert" icon={CircleX} className="mt-5" title={t('verify.notAos')}>
              {t('verify.notAos.fix')}
              {report.findings[0]?.about && <code className="mt-2 block text-sm opacity-80">{report.findings[0].about}</code>}
            </Notice>
          ) : (
            <>
              <div className={cx('rise mt-5 overflow-hidden rounded-(--radius-card) border shadow-(--shadow-card)', STATE[state].edge)}>
                <div className={cx('flex items-start gap-3 px-6 py-4', STATE[state].band)}>
                  <StateIcon className="mt-0.5 size-6 shrink-0" aria-hidden="true" />
                  <div>
                    <p className="text-lead font-semibold">{t(`verify.state.${state}` as Key)}</p>
                    <p className="text-base opacity-90">{t(`verify.state.${state}.text` as Key)}</p>
                  </div>
                </div>
                <div className="grid gap-px bg-paper-3 sm:grid-cols-3">
                  <Verdict icon={ShieldCheck} title={t('answer.integrity')} question={t('answer.integrity.text')} answer={INTEGRITY[report.integrity]} />
                  <Verdict icon={Link2} title={t('answer.chain')} question={t('answer.chain.text')} answer={CHAIN[report.chain]} />
                  <Verdict icon={Fingerprint} title={t('answer.origin')} question={t('answer.origin.text')} answer={ORIGIN[report.origin]} />
                </div>
              </div>

              {report.content === 'not-checked' && (
                <Notice tone="pending" icon={TriangleAlert} className="mt-4" title={t('verify.content.unchecked', { format: report.format ?? '' })}>
                  {t('verify.content.unchecked.text')}
                </Notice>
              )}
              {errors.length > 0 && (
                <Notice tone="alert" icon={CircleX} className="mt-4" title={t('verify.errors')}>
                  <ul className="grid gap-1">
                    {errors.map((f, i) => (
                      <li key={i}>
                        {f.segment ? `${t('verify.segment', { n: f.segment })}: ` : ''}
                        {findingText(f)}
                      </li>
                    ))}
                  </ul>
                </Notice>
              )}
              {warnings.length > 0 && (
                <Notice tone="pending" icon={TriangleAlert} className="mt-4" title={t('verify.warnings')}>
                  <ul className="grid gap-1">
                    {warnings.map((f, i) => (
                      <li key={i}>
                        {f.segment ? `${t('verify.segment', { n: f.segment })}: ` : ''}
                        {findingText(f)}
                      </li>
                    ))}
                  </ul>
                </Notice>
              )}

              <h2 className="mt-12 text-heading print:mt-6">{t('verify.segments')}</h2>
              <ol className="mt-6">
                {report.segments.map((s, i) => (
                  <Segment key={s.sequence} segment={s} last={i === report.segments.length - 1} brief={hr !== null} />
                ))}
              </ol>
              <div className="mt-8 text-sm text-ink-3">
                <p className="font-medium text-ink-2">{t('verify.limit.title')}</p>
                <ul className="mt-1.5 grid gap-1">
                  <li>{t('verify.limit.1')}</li>
                  <li>{t('verify.limit.2')}</li>
                  <li>{t('verify.limit.3')}</li>
                </ul>
              </div>

              {/* what the file says of salary, under its verdict and never without it */}
              {hr && <Payslips hr={hr} report={report} />}

              {/* giving part of the file: the page that prepares the copy takes the file from here */}
              {hr && report.valid && bytes && (
                <div className="mt-12 flex flex-wrap items-center justify-between gap-4 border-t-2 border-ink pt-5 print:hidden">
                  <div className="min-w-0">
                    <h2 className="text-lead">{t('share.fromVerify')}</h2>
                    <p className="mt-1 text-ink-2">{t('share.fromVerify.text')}</p>
                  </div>
                  <Button onClick={() => void navigate('/share', { state: { name: file?.name ?? 'file.hr', bytes }, viewTransition: true })}>
                    <FileOutput aria-hidden="true" />
                    {t('share.fromVerify')}
                  </Button>
                </div>
              )}
              {/* a printed page says where it comes from, and that only the file proves */}
              <p className="mt-8 hidden text-sm text-ink-2 print:block">{t('pay.printed', { site: window.location.host, at: dates.moment(printedAt) })}</p>
            </>
          )}
        </div>
      )}
    </div>
  )
}
