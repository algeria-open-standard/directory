import { ArrowRight, ArrowUpRight, Building2, Calculator, Check, Factory, GraduationCap, Landmark, Plane, Plus, ShoppingCart, Stethoscope, Truck, Users, Wheat, type LucideIcon } from 'lucide-react'
import { Fragment, type ReactNode } from 'react'
import { Link } from 'react-router-dom'

import { Mark, Seal, Star, Weave } from '@/design/motifs'
import { SealedInvoice } from '@/design/SealedInvoice'
import { ButtonLink, GitHubMark, cx } from '@/design/ui'
import { standard } from '@/generated/standard'
import type { Key } from '@/i18n/en'
import { useI18n } from '@/lib/i18n'

import { GITHUB, REPO, REPOS } from './Shell'

// The first page tells the project in the order a visitor asks about it: what
// it is, the vision behind it, how wide it reaches, how it works, where it
// stands, how the standard is built, why it can be relied on, the tools, whom
// it is for, where an implementer starts, the first questions, and the way in.
// What it states of the standard (versions, the example it draws, the output
// of the reference tool) is generated from the repository of the standard
// (scripts/sync-standard.mjs), never typed here.
//
// Every part is made the same way: a small name under a star, a title, a
// sentence, then its matter, on cards where things stand side by side.

const outside = { target: '_blank', rel: 'noreferrer' } as const
const out = 'link inline-flex items-center gap-1 font-medium text-forest'
/** What holds content: a white sheet with a fine edge. */
const card = 'rounded-(--radius-card) border border-paper-3 bg-white'
/** The room a part of the page is given. */
const room = 'py-16 lg:py-24'

/** The head of a part: its name under the star of the standard, its title, and a sentence. */
function Head({ label, title, text, light, center, className }: { label: string; title: string; text?: string; light?: boolean; center?: boolean; className?: string }) {
  return (
    <div className={cx('max-w-3xl', center && 'mx-auto text-center', className)}>
      <p className={cx('flex items-center gap-2 text-sm font-medium', center && 'justify-center', light ? 'text-brass-light' : 'text-forest')}>
        <Star size={14} className={light ? 'text-brass-light' : 'text-brass'} />
        {label}
      </p>
      <h2 className={cx('mt-4 text-title', light && 'text-paper')}>{title}</h2>
      {text && <p className={cx('mt-4 text-lead', light ? 'text-paper/75' : 'text-ink-2')}>{text}</p>}
    </div>
  )
}

function Hero() {
  const { t } = useI18n()
  return (
    <section className="relative isolate overflow-hidden">
      <Weave still className="absolute inset-0 -z-10 rtl:-scale-x-100" fade="radial-gradient(ellipse at 88% 30%, black 0%, transparent 58%)" opacity={0.55} />
      {/* the headline starts where the sheet does: the two are read from the same line down */}
      <div className="wrap grid items-start gap-x-10 gap-y-12 pt-10 pb-10 lg:grid-cols-12 lg:pt-14 lg:pb-12">
        <div className="lg:col-span-6 lg:pt-7">
          <h1 className="text-display">
            <span className="block">{t('home.title.1')}</span>
            <em className="block text-forest">{t('home.title.2')}</em>
          </h1>
          <p className="mt-6 max-w-xl text-lead text-ink-2">{t('home.lead')}</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <ButtonLink to="/verify" size="large">
              {t('home.cta.verify')}
            </ButtonLink>
            <ButtonLink to={GITHUB} variant="outline" size="large">
              <GitHubMark />
              {t('home.cta.github')}
            </ButtonLink>
          </div>
        </div>
        <div className="lg:col-span-6 lg:ps-6">
          <SealedInvoice />
        </div>
      </div>
    </section>
  )
}

// ---- the vision ------------------------------------------------------------------------------

// Programs of different trades, on a circle: a sign each and no name, since they stand for any program.
// The seventh place is that of the program that comes next.
const TRADES: LucideIcon[] = [Users, ShoppingCart, Calculator, Stethoscope, GraduationCap, Truck]
const place = (i: number) => {
  const angle = (i / (TRADES.length + 1)) * 2 * Math.PI - Math.PI / 2
  return { x: 50 + 39 * Math.cos(angle), y: 50 + 39 * Math.sin(angle) }
}
const PROGRAMS = TRADES.map((icon, i) => ({ icon, ...place(i) }))
const NEXT = place(TRADES.length)
const PAIRS = PROGRAMS.flatMap((a, i) => PROGRAMS.slice(i + 1).map((b) => [a, b] as const))

/**
 * The same programs, drawn twice, and the one that comes next, in broken
 * line. Linked two by two, every pair has its own link, and the newcomer
 * needs one with each of the others. Linked through the format, each has one
 * link, the newcomer too. The links are counted by drawing them.
 */
function Network({ shared }: { shared?: boolean }) {
  const box = 'absolute grid size-10 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-control border bg-white'
  const at = (p: { x: number; y: number }) => ({ left: `${p.x}%`, top: `${p.y}%` })
  const ink = shared ? 'var(--color-forest)' : 'var(--color-ink)'
  return (
    <div className="relative mx-auto aspect-square w-full max-w-[19rem]" dir="ltr" aria-hidden="true">
      <svg viewBox="0 0 100 100" className="absolute inset-0 size-full">
        {shared ? (
          <>
            {PROGRAMS.map((p, i) => (
              <line key={i} x1="50" y1="50" x2={p.x} y2={p.y} stroke={ink} strokeWidth="0.7" />
            ))}
            <line x1="50" y1="50" x2={NEXT.x} y2={NEXT.y} stroke={ink} strokeWidth="0.7" strokeDasharray="1.6 1.8" />
          </>
        ) : (
          <>
            {PAIRS.map(([a, b], i) => (
              <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={ink} strokeOpacity="0.45" strokeWidth="0.5" />
            ))}
            {PROGRAMS.map((p, i) => (
              <line key={`n${i}`} x1={NEXT.x} y1={NEXT.y} x2={p.x} y2={p.y} stroke={ink} strokeOpacity="0.45" strokeWidth="0.5" strokeDasharray="1.6 1.8" />
            ))}
          </>
        )}
      </svg>
      {PROGRAMS.map(({ icon: Icon, ...p }, i) => (
        <span key={i} className={cx(box, shared ? 'border-forest/45 text-forest' : 'border-ink/30 text-ink-2')} style={at(p)}>
          <Icon className="size-5" strokeWidth={1.6} />
        </span>
      ))}
      <span className={cx(box, 'border-dashed', shared ? 'border-forest/60 text-forest' : 'border-ink/40 text-ink-3')} style={at(NEXT)}>
        <Plus className="size-4" />
      </span>
      {shared && (
        <span className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-forest-pale p-1">
          <Mark size={54} />
        </span>
      )}
    </div>
  )
}

// what each of the three points of the vision comes to, as an engineer writes it
const IN_SHORT = ['n(n−1)/2 · O(n²)', 'n · O(n)', 'ZIP · JSON Schema · JWS · Ed25519']

/** Why the project exists: an ecosystem built in separate pieces, why linking programs two by two does not mend it, and what a shared format changes. */
function Vision() {
  const { t } = useI18n()
  return (
    <section className="wrap pt-8 pb-16 lg:pt-10 lg:pb-24">
      <div className="grid gap-x-16 gap-y-8 lg:grid-cols-2">
        <Head label={t('vision.label')} title={t('vision.title')} />
        <div className="grid content-start gap-4 text-lead text-ink-2 lg:pt-9">
          <p>{t('vision.text.1')}</p>
          <p>{t('vision.text.2')}</p>
          <p>{t('vision.text.3')}</p>
        </div>
      </div>

      {/* each side says what it shows before it shows it, and ends on the count of its links */}
      <figure aria-label={t('vision.figure')} className={cx(card, 'mt-14 grid overflow-hidden md:grid-cols-2')}>
        {([false, true] as const).map((shared) => (
          <div key={String(shared)} className={cx('px-6 py-10 text-center lg:py-12', shared ? 'border-t border-paper-3 bg-forest-pale/45 md:border-s md:border-t-0' : 'bg-paper-2/70')}>
            <h3 className={cx('text-heading', shared && 'text-forest')}>{t(shared ? 'vision.hub' : 'vision.mesh')}</h3>
            <div className="mt-8">
              <Network shared={shared} />
            </div>
            <p className="mx-auto mt-8 max-w-sm text-ink-2">{t(shared ? 'vision.hub.text' : 'vision.mesh.text')}</p>
            <p className="mt-5 inline-flex flex-wrap items-baseline justify-center gap-x-2.5 rounded-control border border-ink/15 bg-white px-3.5 py-1.5 text-sm">
              <span className="text-ink-2">{t('vision.links')}</span>
              <span className={cx('mono font-medium', shared ? 'text-forest' : 'text-ink')}>{shared ? PROGRAMS.length : PAIRS.length}</span>
              <span className="mono text-ink-3">{shared ? 'n' : 'n(n−1)/2'}</span>
            </p>
            <p className="mt-2 text-sm text-ink-3">{t('vision.next', { count: shared ? 1 : PROGRAMS.length })}</p>
          </div>
        ))}
      </figure>

      <ul className="mt-6 grid gap-6 md:grid-cols-3">
        {[1, 2, 3].map((n) => (
          <li key={n} className={cx(card, 'flex flex-col p-6 lg:p-7')}>
            <h3 className="text-heading">{t(`vision.${n}` as Key)}</h3>
            <p className="mt-3 text-ink-2">{t(`vision.${n}.text` as Key)}</p>
            <p className="mono mt-auto pt-5 text-sm text-forest">{IN_SHORT[n - 1]}</p>
          </li>
        ))}
      </ul>
    </section>
  )
}

// ---- how wide it reaches ---------------------------------------------------------------------------

// Where a format can be written. The first ones have one today; none of this is a closed list: the last place is the visitor's.
const SECTORS: { key: Key; icon: LucideIcon; available?: boolean }[] = [
  { key: 'sector.hr', icon: Users, available: true },
  { key: 'sector.commerce', icon: ShoppingCart, available: true },
  { key: 'sector.accounting', icon: Calculator, available: true },
  { key: 'sector.health', icon: Stethoscope },
  { key: 'sector.education', icon: GraduationCap },
  { key: 'sector.finance', icon: Landmark },
  { key: 'sector.logistics', icon: Truck },
  { key: 'sector.industry', icon: Factory },
  { key: 'sector.agriculture', icon: Wheat },
  { key: 'sector.construction', icon: Building2 },
  { key: 'sector.tourism', icon: Plane },
]

/** The standard is not of one trade: the industries it can serve, the documents each one exchanges, and the place left for the next. */
function Sectors() {
  const { t } = useI18n()
  return (
    <section className="bg-paper-2">
      <div className={cx('wrap', room)}>
        <Head label={t('sectors.label')} title={t('sectors.title')} text={t('sectors.text')} />
        <ul className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {SECTORS.map(({ key, icon: Icon, available }) => (
            <li key={key} className={cx(card, 'flex flex-col p-5')}>
              <div className="flex items-center justify-between gap-3">
                <Icon className="size-6 text-forest" strokeWidth={1.6} aria-hidden="true" />
                {available && (
                  <span className="inline-flex items-center gap-1 text-sm font-medium text-forest">
                    <Check className="size-3.5" aria-hidden="true" />
                    {t('sectors.available')}
                  </span>
                )}
              </div>
              <h3 className="mt-4 text-lead">{t(key)}</h3>
              <p className="mt-1 text-sm text-ink-2">{t(`${key}.text` as Key)}</p>
            </li>
          ))}
          {/* the place that is not taken yet: whoever needs it proposes it */}
          <li className="flex flex-col rounded-(--radius-card) border border-dashed border-forest/45 p-5">
            <Star size={24} outline className="text-brass" />
            <h3 className="mt-4 text-lead">{t('sector.yours')}</h3>
            <p className="mt-1 text-sm text-ink-2">{t('sector.yours.text')}</p>
            <a href={`${REPO}/blob/main/process/README.md`} {...outside} className={cx(out, 'mt-auto pt-3 text-sm')}>
              {t('sector.yours.link')}
              <ArrowUpRight className="size-4 rtl:-scale-x-100" aria-hidden="true" />
            </a>
          </li>
        </ul>
      </div>
    </section>
  )
}

// ---- how it works ----------------------------------------------------------------------------------

const anatomy = standard.invoice.anatomy
/** A long value cut in its middle: its beginning and its end are enough to know it by. */
const cut = (value: string, head: number, tail = 4) => (value.length > head + tail + 1 ? `${value.slice(0, head)}…${tail ? value.slice(-tail) : ''}` : value)
const bytes = (size: number) => `${size.toLocaleString('en').replace(',', ' ')} B`

/** What a machine reads, set as on a terminal: the name of what is shown, then its lines. It keeps its direction whatever the language of the page. */
function Plate({ name, label, children }: { name: string; label?: string; children: ReactNode }) {
  return (
    <figure aria-label={label} className="mono overflow-hidden rounded-(--radius-card) bg-night text-sm leading-[1.75] text-paper/80">
      <figcaption className="border-b border-paper/10 px-5 py-2.5 text-paper/55">{name}</figcaption>
      <div className="overflow-x-auto p-5">{children}</div>
    </figure>
  )
}
const Line = ({ children, lit }: { children?: ReactNode; lit?: boolean }) => <div className={cx('w-fit whitespace-pre', lit && 'text-forest-bright')}>{children || ' '}</div>
/** A name of the format, in brass: what the specification defines, as against what a file holds. */
const K = ({ children }: { children: ReactNode }) => <span className="text-brass-light">{children}</span>

/** What the reference tool prints for the example, as it prints it: the long key identifier is cut, nothing else is touched. */
function Verdict() {
  const { t } = useI18n()
  const lines = standard.example.lines.map((line) => line.replace(/(key [A-Za-z0-9_-]{12})[A-Za-z0-9_-]+/, '$1…'))
  return (
    <Plate name="aos verify" label={t('home.terminal')}>
      <Line>
        <span className="text-paper/50 select-none">$ </span>
        <span className="text-paper">{standard.example.command}</span>
      </Line>
      {lines.map((line, i) => (
        <Line key={i} lit={i === 0}>
          {line}
        </Line>
      ))}
    </Plate>
  )
}

/**
 * How a file is made and read, on the example the page opens with: the
 * archive, the header of its segment, its seal, the fingerprint a directory
 * may witness, and what a reader says of it. Every value on the dark plates
 * is read from that file (scripts/sync-standard.mjs); each step names the
 * section of the specification that rules it.
 */
function How() {
  const { t } = useI18n()
  const { header, seal } = anatomy
  const widest = Math.max(...anatomy.entries.map((e) => e.name.length))
  const steps: { spec: [file: string, section: string]; plate: ReactNode }[] = [
    {
      spec: ['core.md', '§2'],
      plate: (
        <Plate name={standard.invoice.file}>
          {anatomy.entries.map((entry, i) => (
            <Fragment key={entry.name}>
              <Line>
                <span className="text-paper">{entry.name.padEnd(widest + 2)}</span>
                <span className="text-paper/50">{bytes(entry.size).padStart(8)}</span>
              </Line>
              {i === 0 && <Line lit>{`  ${anatomy.mediaType}`}</Line>}
            </Fragment>
          ))}
        </Plate>
      ),
    },
    {
      spec: ['core.md', '§3–4'],
      plate: (
        <Plate name="segments/0001/segment.json">
          <Line>{'{'}</Line>
          <Line>
            {'  '}
            <K>"aos"</K>: "{header.aos}",
          </Line>
          <Line>
            {'  '}
            <K>"format"</K>: {`{ "id": "${header.format.id}", "version": "${header.format.version}" },`}
          </Line>
          <Line>
            {'  '}
            <K>"sequence"</K>: {header.sequence},
          </Line>
          <Line>
            {'  '}
            <K>"createdAt"</K>: "{header.createdAt}",
          </Line>
          <Line>
            {'  '}
            <K>"issuer"</K>: {`{ "name": "${header.issuer}", … },`}
          </Line>
          <Line>
            {'  '}
            <K>"previous"</K>: {JSON.stringify(header.previous)},
          </Line>
          <Line>
            {'  '}
            <K>"parts"</K>: [{'{'}
          </Line>
          <Line>
            {'    '}
            <K>"path"</K>: "{header.part.path}", <K>"size"</K>: {header.part.size},
          </Line>
          <Line lit>{`    "digest": "${cut(header.part.digest, 24, 8)}"`}</Line>
          <Line>{'  }]'}</Line>
          <Line>{'}'}</Line>
        </Plate>
      ),
    },
    {
      spec: ['seal.md', '§2–3'],
      plate: (
        <Plate name="segments/0001/seals.json">
          <Line>
            <K>protected </K> {`{ "alg": "${seal.alg}", "typ": "${seal.typ}",`}
          </Line>
          <Line>{`             "kid": "${cut(seal.kid, 12, 0)}", "aosKind": "${seal.aosKind}", "aosRole": "${seal.aosRole}" }`}</Line>
          <Line>
            <K>payload   </K> segment.json <span className="text-paper/50">(detached)</span>
          </Line>
          <Line lit>{`signature   ${cut(anatomy.signature, 28, 8)}`}</Line>
          <Line />
          <Line>
            <span className="text-paper/50">{'input     = ASCII(protected) || "." || BASE64URL(segment.json)'}</span>
          </Line>
        </Plate>
      ),
    },
    {
      spec: ['seal.md', '§6'],
      plate: (
        <Plate name="fingerprint">
          <Line>
            <span className="text-paper/50">{'SHA-256( protected || "." || signature )'}</span>
          </Line>
          <Line lit>{cut(anatomy.fingerprint, 40, 8)}</Line>
        </Plate>
      ),
    },
    { spec: ['core.md', '§5'], plate: <Verdict /> },
  ]
  return (
    <section className={cx('wrap', room)}>
      <Head label={t('how.label')} title={t('how.title')} text={t('how.text')} />
      <ol className="mt-12 grid gap-4">
        {steps.map(({ spec: [file, section], plate }, i) => (
          <li key={i} className={cx(card, 'grid items-start gap-x-10 gap-y-6 p-5 lg:grid-cols-12 lg:p-7')}>
            <div className="lg:col-span-4">
              {/* which of the two the step belongs to: the format, that all adopt, or the seal, that is added to it */}
              <p className="flex flex-wrap items-baseline gap-x-3 text-sm">
                <span className="mono text-brass">{String(i + 1).padStart(2, '0')}</span>
                <span className={cx('font-medium', i < 2 ? 'text-forest' : i < 4 ? 'text-wax-deep' : 'text-ink-2')}>{t(i < 2 ? 'how.tag.format' : i < 4 ? 'how.tag.seal' : 'how.tag.read')}</span>
              </p>
              <h3 className="mt-2 text-heading">{t(`how.${i + 1}` as Key)}</h3>
              <p className="mt-3 text-ink-2">{t(`how.${i + 1}.text` as Key)}</p>
              <a href={`${REPO}/blob/main/spec/${file}`} {...outside} className={cx(out, 'mt-4 text-sm')}>
                {t('how.spec')}: <span className="mono">{`${file} ${section}`}</span>
                <ArrowUpRight className="size-4 rtl:-scale-x-100" aria-hidden="true" />
              </a>
            </div>
            <div className="min-w-0 lg:col-span-8">{plate}</div>
          </li>
        ))}
      </ol>
    </section>
  )
}

// ---- where the project stands ----------------------------------------------------------------

const TRACKS: { name: Key; stops: Key[]; ours: boolean }[] = [
  { name: 'position.track.state', stops: ['position.track.state.1', 'position.track.state.2', 'position.track.state.3'], ours: false },
  { name: 'position.track.aos', stops: ['position.track.aos.1', 'position.track.aos.2', 'position.track.aos.3'], ours: true },
]

/**
 * Two tracks drawn side by side, the public framework above and the project
 * below, which bend at their end and meet in one seal. On a narrow screen the
 * two are told one after the other.
 */
function Tracks() {
  const { t } = useI18n()
  const stop = (ours: boolean) => cx('block size-3.5 rounded-full border-2', ours ? 'border-forest-bright bg-forest-bright' : 'border-brass-light bg-night')
  const name = (ours: boolean) => cx('text-sm font-semibold', ours ? 'text-forest-bright' : 'text-brass-light')
  return (
    <figure aria-label={t('position.figure')} className="mt-14">
      <div className="hidden md:grid md:grid-cols-[9.5rem_repeat(3,minmax(0,1fr))_3rem_minmax(0,13rem)] md:grid-rows-[1rem_auto_3rem_1rem_auto]">
        {TRACKS.map((track, k) => {
          const row = k === 0 ? 1 : 4
          return (
            <Fragment key={track.name}>
              <p className={cx(name(track.ours), '-mt-1 pe-4')} style={{ gridRow: `${row} / span 2`, gridColumn: 1 }}>
                {t(track.name)}
              </p>
              <span className={cx('h-px self-center', track.ours ? 'bg-forest-bright' : 'bg-brass-light/70')} style={{ gridRow: row, gridColumn: '2 / 5' }} aria-hidden="true" />
              {track.stops.map((s, i) => (
                <Fragment key={s}>
                  <span className={cx('self-center', stop(track.ours))} style={{ gridRow: row, gridColumn: i + 2 }} aria-hidden="true" />
                  <p className="mt-3 pe-6 text-sm text-paper/75" style={{ gridRow: row + 1, gridColumn: i + 2 }}>
                    {t(s)}
                  </p>
                </Fragment>
              ))}
            </Fragment>
          )
        })}
        {/* the bend: each line leaves its height and reaches the middle, where the seal is */}
        <svg className="h-[calc(100%-1rem)] w-full self-center rtl:-scale-x-100" style={{ gridRow: '1 / 5', gridColumn: 5 }} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 0 C 60 0, 40 50, 100 50" fill="none" stroke="var(--color-brass-light)" strokeOpacity="0.7" strokeWidth="1" vectorEffect="non-scaling-stroke" />
          <path d="M0 100 C 60 100, 40 50, 100 50" fill="none" stroke="var(--color-forest-bright)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        </svg>
        <div className="flex items-center gap-3" style={{ gridRow: '1 / 5', gridColumn: 6 }}>
          <Seal size={52} tone="light" className="shrink-0" />
          <p className="font-display text-lead leading-snug font-[560] text-paper rtl:font-semibold">{t('position.meet')}</p>
        </div>
        <p className="mt-3 text-sm text-paper/65" style={{ gridRow: 5, gridColumn: 6 }}>
          {t('position.meet.text')}
        </p>
      </div>

      <div className="grid gap-9 md:hidden">
        {TRACKS.map((track) => (
          <div key={track.name}>
            <p className={name(track.ours)}>{t(track.name)}</p>
            <ol className={cx('mt-4 grid gap-4 border-s ps-6', track.ours ? 'border-forest-bright' : 'border-brass-light/60')}>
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
            <p className="font-display text-lead font-[560] text-paper rtl:font-semibold">{t('position.meet')}</p>
            <p className="mt-1 text-sm text-paper/65">{t('position.meet.text')}</p>
          </div>
        </div>
      </div>
    </figure>
  )
}

/** The one part of the site that says where the project stands with regard to the public framework: beside it, in no way in its place. */
function Position() {
  const { t } = useI18n()
  return (
    <section id="position" className="relative isolate scroll-mt-16 overflow-hidden bg-night text-paper">
      <Weave still className="absolute inset-0 -z-10 rtl:-scale-x-100" color="var(--color-brass-light)" opacity={0.13} fade="radial-gradient(ellipse at 95% 0%, black 0%, transparent 60%)" />
      <div className={cx('wrap', room)}>
        <Head light label={t('position.label')} title={t('position.title')} />
        <div className="mt-6 grid max-w-4xl gap-x-10 gap-y-4 text-lead text-paper/75 md:grid-cols-2">
          <p>{t('position.text.1')}</p>
          <p>{t('position.text.2')}</p>
        </div>
        <Tracks />
        <ul className="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((n) => (
            <li key={n} className="rounded-(--radius-card) border border-paper/12 bg-paper/[0.04] p-5">
              <h3 className="text-lead text-paper">{t(`position.${n}` as Key)}</h3>
              <p className="mt-2 text-paper/70">{t(`position.${n}.text` as Key)}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

// ---- how the standard is built -----------------------------------------------------------------

// what the standard takes as it is from open standards: their names are the same in every language
const WORLD = ['ZIP', 'JSON', 'JSON Schema', 'JWS', 'Ed25519', 'SHA-256', 'ISO 4217', 'ISO 3166']

interface Layer {
  name: Key
  text: Key
  href: string
}
/** A layer of the standard, as a band: its name, what it defines, and where it is written. */
function Band({ layer, className, stacked }: { layer: Layer; className: string; stacked?: boolean }) {
  const { t } = useI18n()
  // side by side where there is room for it; in a narrow column, the name and the way to the text above, what it defines under them
  return (
    <li className={cx('grid gap-x-5 gap-y-1 rounded-control border px-4 py-3.5', stacked ? 'grid-cols-[minmax(0,1fr)_auto] items-baseline' : 'sm:grid-cols-[8.5rem_minmax(0,1fr)_auto] sm:items-baseline', className)}>
      <h4 className="font-display text-lead font-[560] tracking-[-0.01em] rtl:font-sans rtl:font-semibold rtl:tracking-normal">{t(layer.name)}</h4>
      <p className={cx('text-ink-2', stacked && 'order-last col-span-2')}>{t(layer.text)}</p>
      <a href={layer.href} {...outside} className={cx(out, 'text-sm')} aria-label={`${t('layer.read')}: ${t(layer.name)}`}>
        {t('layer.read')}
        <ArrowUpRight className="size-4 rtl:-scale-x-100" aria-hidden="true" />
      </a>
    </li>
  )
}

/**
 * The standard in its two parts, kept apart as the specification keeps them
 * (core.md, 8: two levels of adoption). The open format is what everyone
 * adopts: the formats, on the building blocks they share, on the core. The
 * seal is added to it, and is no part of a format: it stands beside, on a
 * broken edge, with what makes it open and what can take its place. Under
 * both, what is taken from the world and what is taken from Algeria.
 */
function Standard() {
  const { t } = useI18n()
  // from what a visitor sees first down to what everything rests on: the deeper, the darker
  const format: [Layer, string][] = [
    [{ name: 'layer.formats', text: 'layer.formats.text', href: `${REPO}/tree/main/formats` }, 'border-forest/20 bg-forest-pale/35'],
    [{ name: 'layer.common', text: 'layer.common.text', href: `${REPO}/tree/main/common` }, 'border-forest/30 bg-forest-pale/70'],
    [{ name: 'layer.core', text: 'layer.core.text', href: `${REPO}/blob/main/spec/core.md` }, 'border-forest/45 bg-forest-pale'],
  ]
  const seal: Layer[] = [
    { name: 'layer.seals', text: 'layer.seals.text', href: `${REPO}/blob/main/spec/seal.md` },
    { name: 'layer.trust', text: 'layer.trust.text', href: `${REPO}/blob/main/spec/trust.md` },
  ]
  const tag = 'rounded-control border px-2.5 py-1 text-sm'
  const head = 'flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1'
  return (
    <section className={cx('wrap', room)}>
      <Head label={t('standard.label')} title={t('home.standard')} text={t('home.standard.text')} />
      <div className="mt-12 grid gap-6 lg:grid-cols-12">
        <div className={cx(card, 'p-5 lg:col-span-7 lg:p-7')}>
          <div className={head}>
            <h3 className="text-heading text-forest">{t('std.format')}</h3>
            <p className="text-sm font-medium text-forest">{t('std.format.tag')}</p>
          </div>
          <p className="mt-2 text-ink-2">{t('std.format.text')}</p>
          <ol className="mt-6 grid gap-2">
            {format.map(([layer, shade]) => (
              <Band key={layer.name} layer={layer} className={shade} />
            ))}
          </ol>
          {/* what the format is made of: taken as it is from the world, and filled with what Algeria writes */}
          <div className="mt-6 border-t border-paper-3 pt-5">
            <p className="font-semibold">{t('blocks.title')}</p>
            <div className="mt-4 grid gap-x-8 gap-y-5 sm:grid-cols-2">
              <div>
                <p className="text-sm text-ink-3">{t('blocks.world')}</p>
                <ul className="mono mt-2 flex flex-wrap gap-2">
                  {WORLD.map((name) => (
                    <li key={name} className={cx(tag, 'border-ink/15 bg-paper')}>
                      {name}
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <p className="text-sm text-ink-3">{t('blocks.algeria')}</p>
                <ul className="mt-2 flex flex-wrap gap-2">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <li key={n} className={cx(tag, 'border-forest/25 bg-forest-pale/60 text-forest-deep')}>
                      {t(`blocks.dz.${n}` as Key)}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </div>

        <div className="rounded-(--radius-card) border border-dashed border-brass bg-white p-5 lg:col-span-5 lg:p-7">
          <div className={head}>
            <h3 className="flex items-center gap-2.5 text-heading">
              <Seal size={26} tone="wax" />
              {t('std.seal')}
            </h3>
            <p className="text-sm font-medium text-wax-deep">{t('std.seal.tag')}</p>
          </div>
          <p className="mt-2 text-ink-2">{t('std.seal.text')}</p>
          <ol className="mt-6 grid gap-2">
            {seal.map((layer) => (
              <Band key={layer.name} layer={layer} stacked className="border-brass/40 bg-brass-pale/50" />
            ))}
          </ol>
          <dl className="mt-6 grid gap-4 border-t border-paper-3 pt-5">
            {(['std.seal.open', 'std.seal.replace'] as const).map((key) => (
              <div key={key}>
                <dt className="font-semibold">{t(key)}</dt>
                <dd className="mt-1 text-ink-2">{t(`${key}.text` as Key)}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </section>
  )
}

// ---- why it can be relied on ---------------------------------------------------------------------

/**
 * The one reason to rely on the project: all of it is open source. The three
 * repositories, each with what it holds, its licence and the way to its code;
 * then what is public beyond the code: the rules, the tests, the decisions.
 */
function OpenSource() {
  const { t } = useI18n()
  const repos: { name: string; text: Key; licence: string; href: string; latin?: boolean }[] = [
    { name: t('oss.standard'), text: 'oss.standard.text', licence: 'CC BY 4.0 · Apache 2.0', href: REPOS.standard },
    { name: t('oss.directory'), text: 'oss.directory.text', licence: 'Apache 2.0', href: REPOS.directory },
    { name: 'AOS Signer', text: 'oss.signer.text', licence: 'Apache 2.0', href: REPOS.signer, latin: true },
  ]
  return (
    <section className="bg-paper-2">
      <div className={cx('wrap', room)}>
        <Head label={t('strength.label')} title={t('strength.title')} text={t('strength.text')} />
        <ul className="mt-12 grid gap-4 md:grid-cols-3">
          {repos.map((repo) => (
            <li key={repo.href}>
              <a href={repo.href} {...outside} className={cx(card, 'group flex h-full flex-col p-6 transition-[border-color,box-shadow] duration-200 hover:border-forest/50 hover:shadow-(--shadow-card) lg:p-7')}>
                <span className="flex items-center justify-between gap-4">
                  <GitHubMark className="size-6 text-ink" />
                  <span className="mono text-sm text-ink-3">{repo.licence}</span>
                </span>
                <span className="mt-5 block font-display text-heading font-[560] tracking-[-0.015em] rtl:font-semibold rtl:tracking-normal" lang={repo.latin ? 'en' : undefined}>
                  {repo.name}
                </span>
                <span className="mt-2 block text-ink-2">{t(repo.text)}</span>
                <span className={cx(out, 'mt-auto pt-5 text-sm')}>
                  {t('oss.source')}
                  <ArrowUpRight className="size-4 rtl:-scale-x-100" aria-hidden="true" />
                </span>
              </a>
            </li>
          ))}
        </ul>
        <ul className="mt-10 grid gap-x-10 gap-y-6 md:grid-cols-3">
          {[1, 2, 3].map((n) => (
            <li key={n} className="flex gap-3">
              <Star size={16} className="mt-1.5 shrink-0 text-brass" />
              <div>
                <h3 className="text-lead">{t(`oss.${n}` as Key)}</h3>
                <p className="mt-1 text-ink-2">{t(`oss.${n}.text` as Key)}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

// ---- the tools ---------------------------------------------------------------------------------

/** What can be used today: two pages of this site, the desktop application, and the directory. */
function Tools() {
  const { t } = useI18n()
  const tools: { to: string; name: string; text: Key; latin?: boolean }[] = [
    { to: '/verify', name: t('home.cta.verify'), text: 'tools.verify.text' },
    { to: '/share', name: t('nav.share'), text: 'tools.share.text' },
    { to: '/signer', name: 'AOS Signer', text: 'tools.signer.text', latin: true },
    { to: '/directory', name: t('tools.directory'), text: 'tools.directory.text' },
  ]
  const title = 'font-display text-heading font-[560] tracking-[-0.015em] rtl:font-semibold rtl:tracking-normal'
  return (
    <section className={cx('wrap', room)}>
      <Head label={t('tools.label')} title={t('home.tools')} text={t('home.tools.text')} />
      <ul className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {tools.map((tool) => (
          <li key={tool.to}>
            <Link to={tool.to} viewTransition className={cx(card, 'group flex h-full flex-col p-6 transition-[border-color,box-shadow] duration-200 hover:border-forest/50 hover:shadow-(--shadow-card)')}>
              <span className={title} lang={tool.latin ? 'en' : undefined}>
                {tool.name}
              </span>
              <span className="mt-2 block text-ink-2">{t(tool.text)}</span>
              <ArrowRight className="mt-auto size-5 translate-y-2 self-end text-forest transition-transform duration-200 group-hover:translate-x-1 rtl:-scale-x-100 rtl:group-hover:-translate-x-1" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

// ---- whom it is for ------------------------------------------------------------------------------

/** Those the project is made for are those who make it. */
function Who() {
  const { t } = useI18n()
  const who: Key[] = ['who.publishers', 'who.developers', 'who.companies']
  return (
    <section className="bg-paper-2">
      <div className={cx('wrap', room)}>
        <Head label={t('who.label')} title={t('home.who')} text={t('home.who.text')} />
        <ul className="mt-12 grid gap-4 md:grid-cols-3">
          {who.map((key) => (
            <li key={key} className={cx(card, 'p-6 lg:p-7')}>
              <h3 className="text-heading">{t(key)}</h3>
              <p className="mt-3 text-ink-2">{t(`${key}.text` as Key)}</p>
            </li>
          ))}
        </ul>
        <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
          <ButtonLink to={`${REPO}/blob/main/CONTRIBUTING.md`}>
            <GitHubMark />
            {t('who.contribute')}
          </ButtonLink>
          <a href={`${REPO}/blob/main/GOVERNANCE.md`} {...outside} className={out}>
            {t('who.governance')}
            <ArrowUpRight className="size-4 rtl:-scale-x-100" aria-hidden="true" />
          </a>
        </div>
      </div>
    </section>
  )
}

// ---- for implementers ----------------------------------------------------------------------------

// The way from nothing to a verified file: fetch the standard, run its tests, verify the example the page opens with.
const EXAMPLES = `../../formats/${anatomy.header.format.id}/examples`
const START = [
  `git clone ${REPO}`,
  'cd standard/impl/js && npm install',
  'npm test',
  `node src/cli.mjs verify ${EXAMPLES}/${standard.invoice.file} --trust ${EXAMPLES}/trust.json`,
]

function Implementers() {
  const { t } = useI18n()
  const links: [Key, string][] = [
    ['home.dev.spec', `${REPO}/tree/main/spec`],
    ['home.dev.reference', `${REPO}/tree/main/impl/js`],
    ['home.dev.findings', `${REPO}/blob/main/registry/findings.json`],
  ]
  return (
    <section className={cx('wrap', room)}>
      <div className="grid items-start gap-x-12 gap-y-10 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <Head label={t('dev.label')} title={t('home.dev')} text={t('home.dev.text')} />
          <ul className={cx(card, 'mt-8 divide-y divide-paper-3')}>
            {links.map(([key, href]) => (
              <li key={key}>
                <a href={href} {...outside} className="flex items-center justify-between gap-4 px-5 py-3.5 font-medium hover:text-forest">
                  {t(key)}
                  <ArrowUpRight className="size-4 shrink-0 text-forest rtl:-scale-x-100" aria-hidden="true" />
                </a>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-sm text-ink-3">{t('home.dev.versions', { core: standard.core, seals: standard.seals })}</p>
        </div>
        <div className="min-w-0 lg:col-span-7 lg:pt-9">
          <Plate name="terminal" label={t('home.dev.quick')}>
            {START.map((command) => (
              <Line key={command}>
                <span className="text-paper/50 select-none">$ </span>
                <span className="text-paper">{command}</span>
              </Line>
            ))}
          </Plate>
        </div>
      </div>
    </section>
  )
}

// ---- the first questions, and the way in ---------------------------------------------------------

/** What a visitor asks first, each answer under its question. */
function Questions() {
  const { t } = useI18n()
  return (
    <section className="bg-paper-2">
      <div className={cx('wrap', room)}>
        <Head center label={t('faq.label')} title={t('faq.title')} />
        <div className={cx(card, 'mx-auto mt-12 max-w-3xl divide-y divide-paper-3')}>
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <details key={n} className="group">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 font-medium hover:text-forest sm:px-6 [&::-webkit-details-marker]:hidden">
                {t(`faq.${n}` as Key)}
                <Plus className="size-4 shrink-0 text-forest transition-transform duration-200 group-open:rotate-45" aria-hidden="true" />
              </summary>
              <p className="px-5 pb-5 text-ink-2 sm:px-6">{t(`faq.${n}.text` as Key)}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  )
}

/** The way in, said once and plainly, on the green of the standard. It closes the page: the footer follows it without a gap. */
function Invitation() {
  const { t } = useI18n()
  return (
    <section className="relative isolate -mb-16 overflow-hidden bg-forest text-paper">
      <Weave still className="absolute inset-0 -z-10 rtl:-scale-x-100" color="var(--color-brass-light)" opacity={0.22} fade="radial-gradient(ellipse at 100% 50%, black 0%, transparent 62%)" />
      <div className="wrap flex flex-wrap items-center justify-between gap-x-12 gap-y-8 py-14 lg:py-20">
        <div className="max-w-2xl">
          <h2 className="text-title text-paper">{t('cta.title')}</h2>
          <p className="mt-4 text-lead text-paper/80">{t('cta.text')}</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <ButtonLink to="/sign-up" variant="light" size="large">
            {t('nav.signup')}
          </ButtonLink>
          {/* a button drawn in outline on the green: none of the looks of a button on paper fits here */}
          <a href={GITHUB} {...outside} className="inline-flex h-13 items-center gap-2.5 rounded-control border border-paper/35 px-7 font-medium whitespace-nowrap text-paper transition-colors duration-200 hover:bg-paper/10 [&_svg]:size-[1.1em]">
            <GitHubMark />
            {t('home.cta.github')}
          </a>
        </div>
      </div>
    </section>
  )
}

export default function Home() {
  return (
    <>
      <Hero />
      <Vision />
      <Sectors />
      <How />
      <Position />
      <Standard />
      <OpenSource />
      <Tools />
      <Who />
      <Implementers />
      <Questions />
      <Invitation />
    </>
  )
}
