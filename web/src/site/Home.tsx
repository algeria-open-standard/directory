import { useQuery } from '@tanstack/react-query'
import { ArrowUpRight, Check, Minus, X, type LucideIcon } from 'lucide-react'
import type { CSSProperties } from 'react'
import { Link } from 'react-router-dom'

import { Rosette, Rule, Seal, Star, Weave } from '@/design/motifs'
import { Reveal, useSeen } from '@/design/motion'
import { SealChain } from '@/design/SealChain'
import { ButtonLink, Heading, Status, cx, type Tone } from '@/design/ui'
import type { Key } from '@/i18n/en'
import { api } from '@/lib/api'
import { useI18n } from '@/lib/i18n'

import { REPO } from './Shell'

// The first page. Each part says one thing, and moves once: when it is first seen.

const after = (seconds: number) => ({ ['--delay' as string]: `${seconds}s` }) as CSSProperties

function Hero() {
  const { t } = useI18n()
  const { data: meta } = useQuery({ queryKey: ['meta'], queryFn: api.meta, staleTime: 60_000 })
  return (
    <section className="relative isolate overflow-hidden">
      <Weave className="absolute inset-0 -z-10 rtl:-scale-x-100" />
      <div className="wrap grid items-center gap-14 pt-12 pb-20 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:pt-20 lg:pb-28">
        <div>
          <h1 className="text-[clamp(2.5rem,6vw,4.6rem)]">
            <span className="rise block">{t('home.title.1')}</span>
            <span className="rise block text-forest" style={after(0.14)}>
              {t('home.title.2')}
            </span>
          </h1>
          <p className="rise mt-7 max-w-xl text-lg text-ink-2 sm:text-xl" style={after(0.28)}>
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
          {meta && meta.counts.organisations > 0 && (
            <p className="rise mt-10 flex items-center gap-3 text-sm text-ink-3" style={after(0.6)}>
              <span className="h-px w-10 origin-left bg-brass rtl:origin-right" style={{ animation: 'grow 0.9s var(--ease-settle) 0.9s both' }} aria-hidden="true" />
              {t('home.counts', meta.counts)}
            </p>
          )}
        </div>
        <div className="rise" style={after(0.3)}>
          <SealChain />
        </div>
      </div>
    </section>
  )
}

/** The three moments of a file, set on one line that is drawn as the part comes into view. */
function How() {
  const { t } = useI18n()
  const [ref, seen] = useSeen<HTMLDivElement>()
  // red wax where a seal is set, the bare star where the file travels, green where it is found sound
  const marks = [<Seal key="a" size={36} tone="wax" />, <Star key="b" size={36} outline className="text-brass" />, <Seal key="c" size={36} tone="forest" />]
  return (
    <section className="wrap py-20 lg:py-28">
      <Reveal>
        <Heading title={t('home.how')} text={t('home.how.text')} />
      </Reveal>
      <div ref={ref} className={cx('relative mt-14', seen && 'seen')}>
        <span className="reveal-line absolute inset-x-0 top-[18px] hidden h-px bg-brass/60 md:block" aria-hidden="true" />
        <span className="reveal-line down absolute start-[18px] top-0 bottom-0 w-px bg-brass/60 md:hidden" aria-hidden="true" />
        <ol className="grid gap-12 md:grid-cols-3 md:gap-10">
          {marks.map((mark, i) => (
            <li key={i} className="relative ps-14 md:ps-0 md:pt-16">
              <span className="mark absolute start-0 top-0 grid size-9 place-items-center rounded-full bg-paper" style={after(0.3 + i * 0.3)}>
                {mark}
              </span>
              <Reveal delay={0.35 + i * 0.3}>
                <h3 className="text-2xl">{t(`home.step.${i + 1}` as Key)}</h3>
                <p className="mt-3 max-w-sm text-ink-2">{t(`home.step.${i + 1}.text` as Key)}</p>
              </Reveal>
            </li>
          ))}
        </ol>
      </div>
    </section>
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

/** Three questions, three columns, each under its own line: they are never added up. */
function Answers() {
  const { t } = useI18n()
  return (
    <section className="bg-paper-2 py-20 lg:py-28">
      <div className="wrap">
        <Reveal>
          <Heading title={t('home.answers')} text={t('home.answers.text')} />
        </Reveal>
        <div className="mt-14 grid gap-12 md:grid-cols-3 md:gap-10">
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
      </div>
    </section>
  )
}

const PARTS: [string, Key][] = [
  ['parts/identity.json', 'format.hr.identity'],
  ['parts/employment.json', 'format.hr.employment'],
  ['parts/payroll/2026.json', 'format.hr.payroll'],
  ['parts/leave.json', 'format.hr.leave'],
  ['parts/documents.json', 'format.hr.documents'],
]

function Formats() {
  const { t } = useI18n()
  const out = 'link mt-7 inline-flex items-center gap-1 font-medium text-forest'
  return (
    <section className="wrap py-20 lg:py-28">
      <Reveal>
        <Heading title={t('home.formats')} text={t('home.formats.text')} />
      </Reveal>
      <div className="mt-14 grid gap-14 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] lg:gap-0">
        <Reveal className="lg:pe-14">
          <div className="flex items-end justify-between gap-4 border-b border-ink pb-4">
            <p className="mono text-6xl leading-none font-medium text-forest">.hr</p>
            <Status tone="pending">{t('format.draft')}</Status>
          </div>
          <h3 className="mt-7 text-2xl">{t('format.hr.title')}</h3>
          <p className="mt-2 text-ink-2">{t('format.hr.text')}</p>
          <dl className="mt-7 divide-y divide-paper-3 border-y border-paper-3">
            {PARTS.map(([path, label]) => (
              <div key={path} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-0.5 py-2.5">
                <dt className="mono text-[0.82rem] text-ink-3">{path}</dt>
                <dd className="text-[0.95rem] font-medium">{t(label)}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-4 text-sm text-ink-3">{t('format.hr.excluded')}</p>
          <a href={`${REPO}/blob/main/formats/hr/README.md`} target="_blank" rel="noreferrer" className={out}>
            {t('format.read')}
            <ArrowUpRight className="size-4 rtl:-scale-x-100" aria-hidden="true" />
          </a>
        </Reveal>
        <Reveal delay={0.15} className="lg:border-s lg:border-paper-3 lg:ps-14">
          <h3 className="text-2xl">{t('format.propose')}</h3>
          <p className="mt-2 text-ink-2">{t('format.propose.text')}</p>
          <a href={`${REPO}/blob/main/process/README.md`} target="_blank" rel="noreferrer" className={out}>
            {t('format.method')}
            <ArrowUpRight className="size-4 rtl:-scale-x-100" aria-hidden="true" />
          </a>
        </Reveal>
      </div>
    </section>
  )
}

function Principles() {
  const { t } = useI18n()
  return (
    <section className="relative isolate overflow-hidden bg-night py-20 text-paper lg:py-28">
      <Rosette className="pointer-events-none absolute -end-52 -top-52 -z-10 text-brass opacity-35" size={680} />
      <div className="wrap">
        <Reveal>
          <Heading light title={t('home.principles')} />
        </Reveal>
        <ul className="mt-8 grid gap-x-16 md:grid-cols-2">
          {[1, 2, 3, 4, 5, 6].map((n, i) => (
            <Reveal as="li" key={n} delay={(i % 2) * 0.12} className="py-7">
              <span className="reveal-line mb-7 block h-px bg-brass-light/45" style={after(0.15 + (i % 2) * 0.12)} aria-hidden="true" />
              <h3 className="text-[1.35rem] text-paper">{t(`principle.${n}` as Key)}</h3>
              <p className="mt-2 max-w-md text-paper/70">{t(`principle.${n}.text` as Key)}</p>
            </Reveal>
          ))}
        </ul>
      </div>
    </section>
  )
}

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
    <section className="wrap py-20 lg:py-28">
      <div className="grid gap-14 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:items-center">
        <Reveal>
          <Heading title={t('home.directory')} text={t('home.directory.text')} />
          <Lines keys={['home.directory.1', 'home.directory.2', 'home.directory.3']} className="mt-8" />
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
    </section>
  )
}

// What the reference implementation prints for the published example, its part lines left out.
const COMMAND = 'node impl/js/src/cli.mjs verify amine-benali-2028.hr --trust trust.json'
const OUTPUT = [
  'amine-benali-2028.hr: valid, sealed  (integrity intact, chain complete, origin known)',
  ' ',
  'segment 1  SARL Atlas Conseil  2026-06-30T15:00:00Z  [first, sealed]',
  '  seal valid  key 4qe6Wy0zTEqx…  T1 trusted (SARL Atlas Conseil, direct)',
  'segment 2  EURL Numidia Tech  2028-09-30T10:30:00Z  [linked, sealed]',
  '  seal valid  key NAZRWh3mvzqj…  T1 trusted (EURL Numidia Tech, direct)',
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
    <section className="wrap pt-20 lg:pt-28">
      <div className="grid gap-12 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:items-center">
        <Reveal>
          <Heading title={t('home.dev')} text={t('home.dev.text')} />
          <Lines keys={['home.dev.1', 'home.dev.2', 'home.dev.3', 'home.dev.4']} className="mt-8" />
          <ButtonLink to={REPO} className="mt-9">
            {t('home.dev.cta')}
            <ArrowUpRight className="rtl:-scale-x-100" aria-hidden="true" />
          </ButtonLink>
        </Reveal>
        <Reveal delay={0.15} className="min-w-0">
          <Terminal />
        </Reveal>
      </div>
    </section>
  )
}

export default function Home() {
  return (
    <>
      <Hero />
      <How />
      <Answers />
      <Formats />
      <Principles />
      <DirectoryTeaser />
      <Rule className="wrap" />
      <Publishers />
    </>
  )
}
