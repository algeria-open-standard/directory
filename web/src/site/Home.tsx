import { useQuery } from '@tanstack/react-query'
import { ArrowDown, ArrowUpRight, Check, Minus, X, type LucideIcon } from 'lucide-react'
import { Fragment, type CSSProperties, type ReactNode } from 'react'
import { Link } from 'react-router-dom'

import { Rosette, Rule, Seal, Star, Weave } from '@/design/motifs'
import { Reveal, useSeen } from '@/design/motion'
import { SealChain } from '@/design/SealChain'
import { ButtonLink, Heading, Status, cx, type Tone } from '@/design/ui'
import { signerRelease } from '@/generated/signer'
import type { Key } from '@/i18n/en'
import { api } from '@/lib/api'
import { useI18n } from '@/lib/i18n'

import { REPO, REPOS } from './Shell'

// The first page. It reads like a printed report: the name of each part in
// the margin, its matter beside it. Each part moves once, when it is first seen.

const after = (seconds: number) => ({ ['--delay' as string]: `${seconds}s` }) as CSSProperties
const outside = { target: '_blank', rel: 'noreferrer' } as const

/** A part of the page: its name in the margin, which stays in sight while the part is read, and its matter beside it. */
function Part({ id, label, light, className, children }: { id?: string; label: string; light?: boolean; className?: string; children: ReactNode }) {
  return (
    <section id={id} className={cx('scroll-mt-16 py-20 lg:py-28', className)}>
      <div className="wrap grid gap-y-7 lg:grid-cols-[10.5rem_minmax(0,1fr)] lg:gap-x-14">
        <div>
          <p className={cx('border-t pt-3 text-sm font-medium lg:sticky lg:top-24', light ? 'border-brass-light/35 text-brass-light' : 'border-ink/25 text-ink-2')}>{label}</p>
        </div>
        <div className="min-w-0">{children}</div>
      </div>
    </section>
  )
}

// ---- the opening ---------------------------------------------------------------------------

function Hero() {
  const { t } = useI18n()
  const { data: meta } = useQuery({ queryKey: ['meta'], queryFn: api.meta, staleTime: 60_000 })
  const facts: { label: Key; value: string; note?: string }[] = [
    { label: 'home.spec.core', value: '0.2', note: t('home.spec.draft') },
    { label: 'home.spec.seals', value: '0.3', note: t('home.spec.draft') },
    { label: 'home.spec.formats', value: '0.1', note: t('home.spec.draft') },
    { label: 'home.spec.licences', value: 'CC BY 4.0 · Apache 2.0' },
  ]
  return (
    <section className="relative isolate overflow-hidden">
      <Weave className="absolute inset-0 -z-10 rtl:-scale-x-100" fade="radial-gradient(ellipse at 92% 12%, black 0%, transparent 52%)" opacity={0.6} />
      <div className="wrap pt-12 pb-16 lg:pt-20 lg:pb-20">
        <p className="rise flex items-center gap-3 text-sm font-medium text-ink-2">
          {/* the green of the flag, and its red kept to a point */}
          <span className="flex h-[3px] w-9 overflow-hidden rounded-full" aria-hidden="true">
            <span className="flex-1 bg-forest" />
            <span className="w-2 bg-wax" />
          </span>
          {t('home.kicker')}
        </p>
        <h1 className="mt-7 max-w-[20ch] text-[clamp(2.5rem,6vw,5.25rem)]">
          <span className="rise block" style={after(0.05)}>
            {t('home.title.1')}
          </span>
          <em className="rise block text-forest" style={after(0.18)}>
            {t('home.title.2')}
          </em>
        </h1>

        <div className="mt-12 grid gap-12 lg:mt-14 lg:grid-cols-12 lg:gap-x-10">
          <div className="lg:col-span-7">
            <p className="rise max-w-2xl text-lg text-ink-2 sm:text-xl" style={after(0.3)}>
              {t('home.lead')}
            </p>
            <div className="rise mt-9 flex flex-wrap gap-3" style={after(0.42)}>
              <ButtonLink to="/verify" size="large">
                {t('home.cta.verify')}
              </ButtonLink>
              <ButtonLink to={REPO} variant="outline" size="large">
                {t('home.cta.spec')}
                <ArrowUpRight className="rtl:-scale-x-100" aria-hidden="true" />
              </ButtonLink>
            </div>
          </div>
          <aside className="rise border-s-2 border-forest ps-6 lg:col-span-4 lg:col-start-9 lg:self-end" style={after(0.55)}>
            <p className="text-sm font-medium text-forest">{t('home.stance.label')}</p>
            <h2 className="mt-2 text-[1.6rem]">{t('home.stance.title')}</h2>
            <p className="mt-3 text-ink-2">{t('home.stance.text')}</p>
            <a href="#mission" className="link mt-4 inline-flex items-center gap-1.5 font-medium text-forest">
              {t('home.stance.more')}
              <ArrowDown className="size-4" aria-hidden="true" />
            </a>
          </aside>
        </div>

        <div className="rise mt-16 border-t border-ink/15 pt-5" style={after(0.7)}>
          <dl className="grid grid-cols-2 gap-x-8 gap-y-5 sm:grid-cols-4">
            {facts.map((f) => (
              <div key={f.label}>
                <dt className="text-xs text-ink-3">{t(f.label)}</dt>
                <dd className="mt-1 flex flex-wrap items-baseline gap-x-2 text-sm font-medium">
                  <span className="mono">{f.value}</span>
                  {f.note && <span className="text-xs font-normal text-honey">{f.note}</span>}
                </dd>
              </div>
            ))}
          </dl>
          {meta && meta.counts.organisations > 0 && <p className="mt-5 text-sm text-ink-3">{t('home.counts', meta.counts)}</p>}
        </div>
      </div>
    </section>
  )
}

// ---- why a community does this ---------------------------------------------------------------

const TRACKS: { name: Key; stops: Key[]; ours: boolean }[] = [
  { name: 'mission.track.state', stops: ['mission.track.state.1', 'mission.track.state.2', 'mission.track.state.3'], ours: false },
  { name: 'mission.track.aos', stops: ['mission.track.aos.1', 'mission.track.aos.2', 'mission.track.aos.3'], ours: true },
]

/**
 * Two tracks drawn side by side, the work of the institutions above and that
 * of the community below, which bend at their end and meet in one seal.
 * On a narrow screen the two are told one after the other.
 */
function Tracks() {
  const { t } = useI18n()
  const [ref, seen] = useSeen<HTMLElement>()
  const line = (ours: boolean) => (ours ? 'bg-forest-bright' : 'bg-brass-light/70')
  const stop = (ours: boolean) => cx('block size-3.5 rounded-full border-2', ours ? 'border-forest-bright bg-forest-bright' : 'border-brass-light bg-night')
  return (
    <figure ref={ref} aria-label={t('mission.figure')} className={cx('mt-16', seen && 'seen')}>
      <div className="hidden md:grid md:grid-cols-[8rem_repeat(3,minmax(0,1fr))_3rem_minmax(0,11.5rem)] md:grid-rows-[1rem_auto_3rem_1rem_auto]">
        {TRACKS.map((track, k) => {
          const row = k === 0 ? 1 : 4
          return (
            <Fragment key={track.name}>
              <p className={cx('-mt-1 pe-4 text-sm font-semibold', track.ours ? 'text-forest-bright' : 'text-brass-light')} style={{ gridRow: `${row} / span 2`, gridColumn: 1 }}>
                {t(track.name)}
              </p>
              <span className={cx('reveal-line h-px self-center', line(track.ours))} style={{ gridRow: row, gridColumn: '2 / 5', ...after(0.1 + k * 0.15) }} aria-hidden="true" />
              {track.stops.map((s, i) => (
                <Fragment key={s}>
                  <span className={cx('mark self-center', stop(track.ours))} style={{ gridRow: row, gridColumn: i + 2, ...after(0.4 + i * 0.25 + k * 0.15) }} aria-hidden="true" />
                  <p className="mt-3 pe-6 text-sm text-paper/75" style={{ gridRow: row + 1, gridColumn: i + 2 }}>
                    {t(s)}
                  </p>
                </Fragment>
              ))}
            </Fragment>
          )
        })}
        {/* the bend: each line leaves its height and reaches the middle, where the seal is */}
        <svg className="answered h-[calc(100%-1rem)] w-full self-center rtl:-scale-x-100" style={{ gridRow: '1 / 5', gridColumn: 5, ...after(1.2) }} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 0 C 60 0, 40 50, 100 50" fill="none" stroke="var(--color-brass-light)" strokeOpacity="0.7" strokeWidth="1" vectorEffect="non-scaling-stroke" />
          <path d="M0 100 C 60 100, 40 50, 100 50" fill="none" stroke="var(--color-forest-bright)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        </svg>
        <div className="flex items-center gap-3" style={{ gridRow: '1 / 5', gridColumn: 6 }}>
          <span className="mark shrink-0" style={after(1.4)}>
            <Seal size={52} tone="light" />
          </span>
          <p className="font-display text-xl leading-snug text-paper">{t('mission.meet')}</p>
        </div>
        <p className="mt-3 text-sm text-paper/65" style={{ gridRow: 5, gridColumn: 6 }}>
          {t('mission.meet.text')}
        </p>
      </div>

      <div className="grid gap-10 md:hidden">
        {TRACKS.map((track) => (
          <div key={track.name}>
            <p className={cx('text-sm font-semibold', track.ours ? 'text-forest-bright' : 'text-brass-light')}>{t(track.name)}</p>
            <ol className={cx('mt-4 grid gap-5 border-s ps-6', track.ours ? 'border-forest-bright' : 'border-brass-light/60')}>
              {track.stops.map((s) => (
                <li key={s} className="relative text-paper/80">
                  <span className={cx('absolute -start-[1.95rem] top-1.5', stop(track.ours))} aria-hidden="true" />
                  {t(s)}
                </li>
              ))}
            </ol>
          </div>
        ))}
        <div className="flex items-start gap-4">
          <Seal size={48} tone="light" className="shrink-0" />
          <div>
            <p className="font-display text-xl text-paper">{t('mission.meet')}</p>
            <p className="mt-1 text-sm text-paper/65">{t('mission.meet.text')}</p>
          </div>
        </div>
      </div>
    </figure>
  )
}

function Mission() {
  const { t } = useI18n()
  return (
    <div className="relative isolate overflow-hidden bg-night text-paper">
      <Rosette className="pointer-events-none absolute -end-64 -top-64 -z-10 text-brass opacity-25" size={760} />
      <Part id="mission" label={t('mission.label')} light>
        <Reveal>
          <h2 className="max-w-4xl text-[clamp(2rem,4.2vw,3.3rem)] text-paper">{t('mission.title')}</h2>
          <div className="mt-8 grid max-w-5xl gap-6 text-paper/75 md:grid-cols-2 md:gap-10">
            <p>{t('mission.text.1')}</p>
            <p>{t('mission.text.2')}</p>
          </div>
        </Reveal>
        <Tracks />
        <ul className="mt-16 grid gap-x-12 gap-y-10 border-t border-paper/10 pt-12 sm:grid-cols-2">
          {[1, 2, 3, 4].map((n, i) => (
            <Reveal as="li" key={n} delay={(i % 2) * 0.12}>
              <h3 className="text-[1.3rem] text-paper">{t(`mission.${n}` as Key)}</h3>
              <p className="mt-2 max-w-md text-paper/70">{t(`mission.${n}.text` as Key)}</p>
            </Reveal>
          ))}
        </ul>
      </Part>
    </div>
  )
}

// ---- the work --------------------------------------------------------------------------------

interface Product {
  name: Key
  text: Key
  status: string
  tone: Tone
  licence: string
  page?: string
  source?: string
  planned?: boolean
}

function Products() {
  const { t } = useI18n()
  const items: Product[] = [
    { name: 'products.standard', text: 'products.standard.text', status: t('products.standard.status'), tone: 'pending', licence: 'CC BY 4.0 · Apache 2.0', source: REPOS.standard },
    { name: 'products.directory', text: 'products.directory.text', status: t('products.directory.status'), tone: 'pending', licence: 'Apache 2.0', page: '/directory', source: REPOS.directory },
    {
      name: 'products.signer',
      text: 'products.signer.text',
      status: signerRelease ? t('products.signer.status', { version: signerRelease.version }) : t('products.signer.status.none'),
      tone: signerRelease ? 'ok' : 'pending',
      licence: 'Apache 2.0',
      page: '/signer',
      source: REPOS.signer,
    },
    { name: 'products.browser', text: 'products.browser.text', status: t('products.browser.status'), tone: 'neutral', licence: 'Apache 2.0', planned: true },
  ]
  const link = 'link inline-flex items-center gap-1 text-forest'
  return (
    <Part label={t('products.label')}>
      <Reveal>
        <Heading title={t('products.title')} text={t('products.text')} />
      </Reveal>
      <ul className="mt-12 border-t border-ink">
        {items.map((p, i) => (
          <Reveal as="li" key={p.name} delay={i * 0.08} className={cx('grid gap-x-10 gap-y-3 border-b py-8 md:grid-cols-[minmax(0,12rem)_minmax(0,1fr)_minmax(0,12rem)]', p.planned ? 'border-dashed border-ink/20' : 'border-paper-3')}>
            <div>
              <h3 className={cx('text-[1.55rem]', p.planned && 'text-ink-2')} lang={p.name === 'products.signer' || p.name === 'products.browser' ? 'en' : undefined}>
                {t(p.name)}
              </h3>
              <p className="mono mt-1.5 text-xs text-ink-3">{p.licence}</p>
            </div>
            <p className="max-w-xl text-ink-2">{t(p.text)}</p>
            <div className="flex flex-col items-start gap-2.5">
              <Status tone={p.tone}>
                <span className={cx('size-1.5 rounded-full', p.planned ? 'border border-current' : 'bg-current')} aria-hidden="true" />
                {p.status}
              </Status>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm font-medium">
                {p.page && (
                  <Link to={p.page} viewTransition className={link}>
                    {t('products.open')}
                  </Link>
                )}
                {p.source && (
                  <a href={p.source} {...outside} className={link}>
                    {t('products.source')}
                    <ArrowUpRight className="size-3.5 rtl:-scale-x-100" aria-hidden="true" />
                  </a>
                )}
                {p.planned && (
                  <a href={`${REPO}/blob/main/CONTRIBUTING.md`} {...outside} className={link}>
                    {t('products.browser.help')}
                    <ArrowUpRight className="size-3.5 rtl:-scale-x-100" aria-hidden="true" />
                  </a>
                )}
              </div>
            </div>
          </Reveal>
        ))}
      </ul>
    </Part>
  )
}

// ---- how a file lives ----------------------------------------------------------------------

/** The three moments of a file, down one line that is drawn as the part comes into view, beside the file itself. */
function How() {
  const { t } = useI18n()
  const [ref, seen] = useSeen<HTMLOListElement>()
  // red wax where a seal is set, the bare star where the file travels, green where it is found sound
  const marks = [<Seal key="a" size={36} tone="wax" />, <Star key="b" size={36} outline className="text-brass" />, <Seal key="c" size={36} tone="forest" />]
  return (
    <Part label={t('home.how.label')} className="bg-paper-2">
      <div className="grid gap-14 xl:grid-cols-[minmax(0,1fr)_minmax(0,25rem)] xl:gap-16">
        <div>
          <Reveal>
            <Heading title={t('home.how')} text={t('home.how.text')} />
          </Reveal>
          <ol ref={ref} className={cx('relative mt-12 grid gap-10', seen && 'seen')}>
            <span className="reveal-line down absolute start-[18px] top-2 bottom-2 w-px bg-brass/60" aria-hidden="true" />
            {marks.map((mark, i) => (
              <li key={i} className="relative ps-16">
                <span className="mark absolute start-0 top-0 grid size-9 place-items-center rounded-full bg-paper-2" style={after(0.3 + i * 0.3)}>
                  {mark}
                </span>
                <Reveal delay={0.25 + i * 0.25}>
                  <h3 className="text-2xl">{t(`home.step.${i + 1}` as Key)}</h3>
                  <p className="mt-2 max-w-lg text-ink-2">{t(`home.step.${i + 1}.text` as Key)}</p>
                </Reveal>
              </li>
            ))}
          </ol>
        </div>
        <Reveal delay={0.2} className="xl:pt-2">
          <SealChain />
        </Reveal>
      </div>
    </Part>
  )
}

interface Verdict {
  label: Key
  tone: Tone
  icon: LucideIcon
}
const ANSWERS: { title: Key; text: Key; verdicts: Verdict[] }[] = [
  {
    title: 'answer.integrity',
    text: 'answer.integrity.text',
    verdicts: [
      { label: 'answer.intact', tone: 'ok', icon: Check },
      { label: 'answer.unproven', tone: 'pending', icon: Minus },
      { label: 'answer.broken', tone: 'alert', icon: X },
    ],
  },
  {
    title: 'answer.chain',
    text: 'answer.chain.text',
    verdicts: [
      { label: 'answer.complete', tone: 'ok', icon: Check },
      { label: 'answer.incomplete', tone: 'pending', icon: Minus },
      { label: 'answer.broken.chain', tone: 'alert', icon: X },
    ],
  },
  {
    title: 'answer.origin',
    text: 'answer.origin.text',
    verdicts: [
      { label: 'answer.known', tone: 'ok', icon: Check },
      { label: 'answer.unknown', tone: 'pending', icon: Minus },
      { label: 'answer.refused', tone: 'alert', icon: X },
    ],
  },
]

/** Three findings, three columns, each under its own line: they are never added up. */
function Answers() {
  const { t } = useI18n()
  return (
    <Part label={t('home.answers.label')}>
      <Reveal>
        <Heading title={t('home.answers')} text={t('home.answers.text')} />
      </Reveal>
      <div className="mt-12 grid gap-12 md:grid-cols-3 md:gap-10">
        {ANSWERS.map((a, i) => (
          <Reveal key={a.title} delay={i * 0.15}>
            <span className="reveal-line block h-0.5 bg-ink" style={after(0.2 + i * 0.15)} aria-hidden="true" />
            <h3 className="mt-6 text-3xl">{t(a.title)}</h3>
            <p className="mt-3 text-ink-2">{t(a.text)}</p>
            <ul className="mt-6 grid gap-2 border-t border-paper-3 pt-5">
              {a.verdicts.map((v) => (
                <li key={v.label}>
                  <Status tone={v.tone} icon={v.icon}>
                    {t(v.label)}
                  </Status>
                </li>
              ))}
            </ul>
          </Reveal>
        ))}
      </div>
    </Part>
  )
}

// ---- the formats ---------------------------------------------------------------------------

const FORMATS: { ext: string; title: Key; text: Key; note: Key; parts: [string, Key][] }[] = [
  {
    ext: 'hr',
    title: 'format.hr.title',
    text: 'format.hr.text',
    note: 'format.hr.excluded',
    parts: [
      ['parts/identity.json', 'format.hr.identity'],
      ['parts/employment.json', 'format.hr.employment'],
      ['parts/payroll/2026.json', 'format.hr.payroll'],
      ['parts/leave.json', 'format.hr.leave'],
      ['parts/documents.json', 'format.hr.documents'],
    ],
  },
  {
    ext: 'firm',
    title: 'format.firm.title',
    text: 'format.firm.text',
    note: 'format.firm.note',
    parts: [
      ['parts/identity.json', 'format.firm.identity'],
      ['parts/representatives.json', 'format.firm.representatives'],
      ['parts/bank.json', 'format.firm.bank'],
      ['parts/activities.json', 'format.firm.activities'],
      ['parts/documents.json', 'format.firm.documents'],
    ],
  },
]

function Formats() {
  const { t } = useI18n()
  const out = 'link inline-flex items-center gap-1 font-medium text-forest'
  return (
    <Part label={t('home.formats.label')} className="bg-paper-2">
      <Reveal>
        <Heading title={t('home.formats')} text={t('home.formats.text')} />
      </Reveal>
      <div className="mt-12 grid gap-14 lg:grid-cols-2 lg:gap-12">
        {FORMATS.map((f, i) => (
          <Reveal key={f.ext} delay={i * 0.15} className="flex flex-col">
            <div className="flex items-end justify-between gap-4 border-b border-ink pb-4">
              <p className="mono text-5xl leading-none font-medium text-forest sm:text-6xl">.{f.ext}</p>
              <Status tone="pending">{t('format.draft')}</Status>
            </div>
            <h3 className="mt-7 text-2xl">{t(f.title)}</h3>
            <p className="mt-2 text-ink-2">{t(f.text)}</p>
            <dl className="mt-7 divide-y divide-paper-3 border-y border-paper-3">
              {f.parts.map(([path, label]) => (
                <div key={path} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-0.5 py-2.5">
                  <dt className="mono text-[0.82rem] text-ink-3">{path}</dt>
                  <dd className="text-[0.95rem] font-medium">{t(label)}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-4 text-sm text-ink-3">{t(f.note)}</p>
            <a href={`${REPO}/blob/main/formats/${f.ext}/README.md`} {...outside} className={cx(out, 'mt-auto self-start pt-6')}>
              {t('format.read')}
              <ArrowUpRight className="size-4 rtl:-scale-x-100" aria-hidden="true" />
            </a>
          </Reveal>
        ))}
      </div>
      <Reveal className="mt-14 flex flex-wrap items-end justify-between gap-6 rounded-(--radius-card) border border-dashed border-ink/25 p-6 sm:p-8">
        <div className="max-w-xl">
          <h3 className="text-2xl">{t('format.propose')}</h3>
          <p className="mt-2 text-ink-2">{t('format.propose.text')}</p>
        </div>
        <a href={`${REPO}/blob/main/process/README.md`} {...outside} className={out}>
          {t('format.method')}
          <ArrowUpRight className="size-4 rtl:-scale-x-100" aria-hidden="true" />
        </a>
      </Reveal>
    </Part>
  )
}

// ---- the rules -----------------------------------------------------------------------------

function Principles() {
  const { t } = useI18n()
  return (
    <Part label={t('home.principles.label')}>
      <Reveal>
        <Heading title={t('home.principles')} />
      </Reveal>
      <ol className="mt-10 grid gap-x-14 md:grid-cols-2">
        {[1, 2, 3, 4, 5, 6].map((n, i) => (
          <Reveal as="li" key={n} delay={(i % 2) * 0.1} className="flex gap-5 border-t border-paper-3 py-6">
            <span className="mono pt-1.5 text-sm text-brass">{String(n).padStart(2, '0')}</span>
            <div>
              <h3 className="text-[1.3rem]">{t(`principle.${n}` as Key)}</h3>
              <p className="mt-1.5 max-w-md text-ink-2">{t(`principle.${n}.text` as Key)}</p>
            </div>
          </Reveal>
        ))}
      </ol>
    </Part>
  )
}

// ---- the directory ---------------------------------------------------------------------------

function Lines({ keys, className }: { keys: Key[]; className?: string }) {
  const { t } = useI18n()
  return (
    <ul className={cx('divide-y divide-paper-3 border-y border-paper-3', className)}>
      {keys.map((key) => (
        <li key={key} className="py-3 text-ink-2">
          {t(key)}
        </li>
      ))}
    </ul>
  )
}

function DirectoryTeaser() {
  const { t } = useI18n()
  return (
    <Part label={t('home.directory.label')}>
      <div className="grid gap-12 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] xl:items-center xl:gap-14">
        <Reveal>
          <Heading title={t('home.directory')} text={t('home.directory.text')} />
          <Lines keys={['home.directory.1', 'home.directory.2', 'home.directory.3', 'home.directory.4']} className="mt-8" />
          <ButtonLink to="/directory" variant="outline" className="mt-9">
            {t('home.directory.cta')}
          </ButtonLink>
        </Reveal>
        <Reveal delay={0.15} className="relative isolate overflow-hidden rounded-(--radius-card) bg-forest p-8 text-paper sm:p-11">
          <Rosette className="pointer-events-none absolute -end-36 -bottom-40 -z-10 text-brass-light opacity-30" size={420} />
          <h3 className="text-[1.7rem] text-paper sm:text-3xl">{t('home.join')}</h3>
          <p className="mt-3 max-w-sm text-paper/80">{t('home.join.text')}</p>
          <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
            <ButtonLink to="/sign-up" variant="light">
              {t('nav.signup')}
            </ButtonLink>
            <Link to="/signer" viewTransition className="link font-medium text-paper">
              {t('home.join.signer')}
            </Link>
          </div>
        </Reveal>
      </div>
    </Part>
  )
}

// ---- for those who write software ----------------------------------------------------------------

// What the reference implementation prints for the published example, its part lines left out.
const COMMAND = 'node impl/js/src/cli.mjs verify amine-benali-2028.hr --trust trust.json'
const OUTPUT = [
  'amine-benali-2028.hr: valid, sealed  (integrity intact, chain complete, origin known)',
  ' ',
  'segment 1  SARL Atlas Conseil  2026-06-30T15:00:00Z  [first, sealed]',
  '  seal valid  key 4qe6Wy0zTEqx…  T1 trusted (SARL Atlas Conseil, direct)',
  '    time declared',
  'segment 2  EURL Numidia Tech  2028-09-30T10:30:00Z  [linked, sealed]',
  '  seal valid  key NAZRWh3mvzqj…  T1 trusted (EURL Numidia Tech, direct)',
  '    time declared',
]

/** A terminal: the command is typed when the block is seen, then the answer comes line by line. */
function Terminal() {
  const [ref, seen] = useSeen<HTMLDivElement>()
  const typing = 1.7
  const line = (i: number) => after(0.5 + typing + 0.3 + i * 0.16)
  return (
    <div ref={ref} className={cx('mono overflow-x-auto rounded-(--radius-card) bg-night p-6 text-[0.8rem] leading-[1.75] text-paper/80 sm:p-7', seen && 'seen')}>
      <div className="typed w-fit whitespace-pre text-paper" style={{ ...after(0.5), ['--span' as string]: `${typing}s`, ['--steps' as string]: COMMAND.length + 2 }}>
        <span className="text-brass-light select-none">$ </span>
        {COMMAND}
      </div>
      {OUTPUT.map((text, i) => (
        <div key={i} className={cx('answered w-fit whitespace-pre', i === 0 && 'text-forest-bright')} style={line(i)}>
          {text}
        </div>
      ))}
      <div className="answered w-fit whitespace-pre" style={line(OUTPUT.length + 1)}>
        <span className="text-brass-light select-none">$ </span>
        <span className="caret inline-block h-[1.05em] w-[0.55em] translate-y-[0.2em] bg-paper/70" />
      </div>
    </div>
  )
}

function Publishers() {
  const { t } = useI18n()
  return (
    <Part label={t('home.dev.label')}>
      <div className="grid gap-10 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] xl:gap-14">
        <Reveal>
          <Heading title={t('home.dev')} text={t('home.dev.text')} />
          <ButtonLink to={REPO} className="mt-9">
            {t('home.dev.cta')}
            <ArrowUpRight className="rtl:-scale-x-100" aria-hidden="true" />
          </ButtonLink>
        </Reveal>
        <Reveal delay={0.12}>
          <Lines keys={['home.dev.1', 'home.dev.2', 'home.dev.3', 'home.dev.4']} />
        </Reveal>
      </div>
      <Reveal delay={0.1} className="mt-12 min-w-0">
        <Terminal />
      </Reveal>
    </Part>
  )
}

// ---- taking part -----------------------------------------------------------------------------

function TakePart() {
  const { t } = useI18n()
  const who: Key[] = ['part.publishers', 'part.developers', 'part.companies', 'part.institutions']
  return (
    <Part label={t('part.label')} className="bg-paper-2">
      <Reveal>
        <Heading title={t('part.title')} text={t('part.text')} />
      </Reveal>
      <ul className="mt-12 grid gap-x-10 gap-y-10 sm:grid-cols-2 xl:grid-cols-4">
        {who.map((key, i) => (
          <Reveal as="li" key={key} delay={i * 0.08} className="border-t-2 border-forest pt-5">
            <h3 className="text-xl">{t(key)}</h3>
            <p className="mt-2 text-ink-2">{t(`${key}.text` as Key)}</p>
          </Reveal>
        ))}
      </ul>
      <Reveal className="mt-12 flex flex-wrap gap-3">
        <ButtonLink to={`${REPO}/blob/main/CONTRIBUTING.md`}>
          {t('part.contribute')}
          <ArrowUpRight className="rtl:-scale-x-100" aria-hidden="true" />
        </ButtonLink>
        <ButtonLink to={`${REPO}/blob/main/GOVERNANCE.md`} variant="outline">
          {t('part.governance')}
          <ArrowUpRight className="rtl:-scale-x-100" aria-hidden="true" />
        </ButtonLink>
      </Reveal>
    </Part>
  )
}

export default function Home() {
  return (
    <>
      <Hero />
      <Mission />
      <Products />
      <How />
      <Answers />
      <Formats />
      <Principles />
      <Rule className="wrap" />
      <DirectoryTeaser />
      <Rule className="wrap" />
      <Publishers />
      <TakePart />
    </>
  )
}
