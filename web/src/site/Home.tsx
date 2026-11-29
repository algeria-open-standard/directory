import { useQuery } from '@tanstack/react-query'
import { ArrowRight, ArrowUpRight } from 'lucide-react'
import type { CSSProperties } from 'react'
import { Link } from 'react-router-dom'

import { Weave } from '@/design/motifs'
import { SealChain } from '@/design/SealChain'
import { ButtonLink } from '@/design/ui'
import { standard } from '@/generated/standard'
import type { Key } from '@/i18n/en'
import { api } from '@/lib/api'
import { useI18n } from '@/lib/i18n'

import { REPO } from './Shell'

// The first page: what the project is, the formats, the tools, and where an
// implementer starts. Four parts and no more. What it states of the standard
// (formats, versions, the output of the reference tool) is generated from the
// repository of the standard (scripts/sync-standard.mjs), never typed here.

const after = (seconds: number) => ({ ['--delay' as string]: `${seconds}s` }) as CSSProperties
const outside = { target: '_blank', rel: 'noreferrer' } as const
const out = 'link inline-flex items-center gap-1 font-medium text-forest'

/** Below this many companies, the directory's count says nothing worth a line. */
const COUNTS_FROM = 20

function Hero() {
  const { t } = useI18n()
  const { data: meta } = useQuery({ queryKey: ['meta'], queryFn: api.meta, staleTime: 60_000 })
  return (
    <section className="relative isolate overflow-hidden">
      <Weave className="absolute inset-0 -z-10 rtl:-scale-x-100" fade="radial-gradient(ellipse at 88% 30%, black 0%, transparent 58%)" opacity={0.55} />
      <div className="wrap grid items-center gap-x-10 gap-y-12 pt-10 pb-14 lg:grid-cols-12 lg:pt-14 lg:pb-16">
        <div className="lg:col-span-7">
          <h1 className="max-w-[17ch] text-display">
            <span className="rise block">{t('home.title.1')}</span>
            <em className="rise block text-forest rtl:not-italic" style={after(0.12)}>
              {t('home.title.2')}
            </em>
          </h1>
          <p className="rise mt-6 max-w-xl text-lead text-ink-2" style={after(0.24)}>
            {t('home.lead')}
          </p>
          <div className="rise mt-8 flex flex-wrap gap-3" style={after(0.36)}>
            <ButtonLink to="/verify" size="large">
              {t('home.cta.verify')}
            </ButtonLink>
            <ButtonLink to={REPO} variant="outline" size="large">
              {t('home.cta.spec')}
              <ArrowUpRight className="rtl:-scale-x-100" aria-hidden="true" />
            </ButtonLink>
          </div>
          {meta && meta.counts.organisations >= COUNTS_FROM && <p className="mt-6 text-sm text-ink-3">{t('home.counts', meta.counts)}</p>}
        </div>
        <div className="rise lg:col-span-5" style={after(0.3)}>
          <SealChain />
        </div>
      </div>
    </section>
  )
}

/** The formats of the standard, as its registry lists them: one ruled line each. */
function Formats() {
  const { t, lang } = useI18n()
  return (
    <section className="wrap border-t border-ink/15 py-14 lg:py-16">
      <h2 className="text-heading">{t('home.formats')}</h2>
      <p className="mt-3 max-w-2xl text-lead text-ink-2">{t('home.formats.text')}</p>

      <div className="mt-8 border-t border-ink">
        <div className="hidden gap-x-8 border-b border-paper-3 py-2.5 text-sm text-ink-3 md:grid md:grid-cols-[8.5rem_minmax(0,1fr)_7rem_4.5rem]" aria-hidden="true">
          <span>{t('format.col.file')}</span>
          <span>{t('format.col.holds')}</span>
          <span>{t('format.col.state')}</span>
        </div>
        <ul>
          {standard.formats.map((f) => (
            <li key={f.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-8 gap-y-1.5 border-b border-paper-3 py-5 md:grid-cols-[8.5rem_minmax(0,1fr)_7rem_4.5rem]">
              <p className="mono text-heading font-medium text-forest">{f.extension}</p>
              <p className="col-span-2 row-start-2 md:col-span-1 md:row-start-auto" title={f.title[lang]}>
                {t(`format.${f.id}.text` as Key)}
              </p>
              <p className="text-sm text-honey md:row-start-auto">{t(`format.state.${f.status}` as Key, { version: f.version })}</p>
              <a href={`${REPO}/blob/main/${f.path}/README.md`} {...outside} className={`${out} col-span-2 justify-self-start md:col-span-1 md:justify-self-end`} aria-label={`${t('format.read')}: ${f.extension}`}>
                {t('format.read')}
                <ArrowUpRight className="size-4 rtl:-scale-x-100" aria-hidden="true" />
              </a>
            </li>
          ))}
        </ul>
      </div>
      <p className="mt-5 text-ink-2">
        {t('format.propose')}{' '}
        <a href={`${REPO}/blob/main/process/README.md`} {...outside} className={out}>
          {t('format.method')}
          <ArrowUpRight className="size-4 rtl:-scale-x-100" aria-hidden="true" />
        </a>
      </p>
    </section>
  )
}

/** What can be used today: two pages of this site, the desktop application, and the directory. */
function Tools() {
  const { t } = useI18n()
  const tools: { to: string; name: string; text: Key; latin?: boolean }[] = [
    { to: '/verify', name: t('home.cta.verify'), text: 'tools.verify.text' },
    { to: '/share', name: t('nav.share'), text: 'tools.share.text' },
    { to: '/signer', name: 'AOS Signer', text: 'tools.signer.text', latin: true },
    { to: '/directory', name: t('tools.directory'), text: 'tools.directory.text' },
  ]
  return (
    <section className="bg-paper-2">
      <div className="wrap py-14 lg:py-16">
        <h2 className="text-heading">{t('home.tools')}</h2>
        <ul className="mt-8 grid gap-x-10 sm:grid-cols-2 lg:grid-cols-4">
          {tools.map((tool) => (
            <li key={tool.to} className="border-t border-ink/25">
              <Link to={tool.to} viewTransition className="group block py-5">
                <span className="flex items-baseline justify-between gap-4">
                  <span className="font-display text-heading font-[560] tracking-[-0.015em] rtl:font-semibold rtl:tracking-normal" lang={tool.latin ? 'en' : undefined}>
                    {tool.name}
                  </span>
                  <ArrowRight className="size-5 shrink-0 translate-y-0.5 text-forest transition-transform duration-200 group-hover:translate-x-1 rtl:-scale-x-100 rtl:group-hover:-translate-x-1" aria-hidden="true" />
                </span>
                <span className="mt-1.5 block text-ink-2">{t(tool.text)}</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

/** What the reference tool prints, as it prints it: the long key identifier is cut, nothing else is touched. */
function Terminal() {
  const { t } = useI18n()
  const lines = standard.example.lines.map((line) => line.replace(/(key [A-Za-z0-9_-]{12})[A-Za-z0-9_-]+/, '$1…'))
  return (
    <figure aria-label={t('home.terminal')} className="mono overflow-x-auto rounded-(--radius-card) bg-night p-5 text-sm leading-[1.7] text-paper/75 sm:p-7">
      <div className="w-fit whitespace-pre text-paper">
        <span className="text-brass-light select-none">$ </span>
        {standard.example.command}
      </div>
      {lines.map((line, i) => (
        <div key={i} className={`w-fit whitespace-pre ${i === 0 ? 'text-forest-bright' : ''}`}>
          {line || ' '}
        </div>
      ))}
    </figure>
  )
}

function Implementers() {
  const { t } = useI18n()
  const links: [Key, string][] = [
    ['home.dev.spec', `${REPO}/tree/main/spec`],
    ['home.dev.reference', `${REPO}/tree/main/impl/js`],
    ['home.dev.findings', `${REPO}/blob/main/registry/findings.json`],
  ]
  return (
    <section className="wrap pt-14 lg:pt-16">
      <div className="grid gap-x-10 gap-y-8 lg:grid-cols-12">
        <div className="lg:col-span-6">
          <h2 className="text-heading">{t('home.dev')}</h2>
          <p className="mt-3 max-w-xl text-lead text-ink-2">{t('home.dev.text')}</p>
        </div>
        <div className="lg:col-span-5 lg:col-start-8">
          <ul className="border-t border-ink">
            {links.map(([key, href]) => (
              <li key={key} className="border-b border-paper-3">
                <a href={href} {...outside} className="group flex items-center justify-between gap-4 py-3 font-medium hover:text-forest">
                  {t(key)}
                  <ArrowUpRight className="size-4 shrink-0 text-forest rtl:-scale-x-100" aria-hidden="true" />
                </a>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-sm text-ink-3">{t('home.dev.versions', { core: standard.core, seals: standard.seals })}</p>
        </div>
      </div>
      <div className="mt-10">
        <Terminal />
      </div>
      <div className="mt-10 flex flex-wrap items-center justify-between gap-x-10 gap-y-5 border-t border-ink/15 pt-6">
        <p>
          <span className="font-semibold">{t('home.join')}</span> <span className="text-ink-2">{t('home.join.text')}</span>
        </p>
        <ButtonLink to="/sign-up">{t('nav.signup')}</ButtonLink>
      </div>
    </section>
  )
}

export default function Home() {
  return (
    <>
      <Hero />
      <Formats />
      <Tools />
      <Implementers />
    </>
  )
}
