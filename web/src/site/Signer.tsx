import { ArrowDown, ArrowUpRight, Download, TriangleAlert } from 'lucide-react'
import type { CSSProperties, ReactNode } from 'react'

import { Rosette, Weave } from '@/design/motifs'
import { Reveal } from '@/design/motion'
import { buttonLook, CopyBox, Heading, Notice } from '@/design/ui'
import { signerRelease as release } from '@/generated/signer'
import type { Key } from '@/i18n/en'
import { useI18n } from '@/lib/i18n'

import { REPOS } from './Shell'

// The page of AOS Signer, the desktop application: what it is for, where the
// key is kept, and the one place to download it, beside what lets a person
// check the file. The pictures are the application itself, not drawings of it.

const after = (seconds: number) => ({ ['--delay' as string]: `${seconds}s` }) as CSSProperties

function useSize() {
  const { lang } = useI18n()
  return (bytes: number) => `${new Intl.NumberFormat(lang === 'ar' ? 'ar-DZ' : 'en-GB', { maximumFractionDigits: 1 }).format(bytes / 1_048_576)} ${lang === 'ar' ? 'ميغابايت' : 'MB'}`
}

/** A view of the application, as it is: the picture changes with the language of the page. */
function Shot({ name, alt, className }: { name: 'seal' | 'request'; alt: string; className?: string }) {
  const { lang } = useI18n()
  return <img src={`/signer/${name}-${lang}.png`} alt={alt} width={1120} height={740} loading={name === 'seal' ? 'eager' : 'lazy'} className={`h-auto w-full rounded-(--radius-card) border border-paper-3 shadow-[0_1px_0_rgb(14_31_23/0.04),0_30px_60px_-30px_rgb(14_31_23/0.45)] ${className ?? ''}`} />
}

function Hero() {
  const { t } = useI18n()
  const size = useSize()
  return (
    <section className="relative isolate overflow-hidden">
      <Weave className="absolute inset-0 -z-10 rtl:-scale-x-100" fade="radial-gradient(ellipse at 30% 30%, black 5%, transparent 70%)" />
      <div className="wrap grid items-center gap-12 pt-12 pb-20 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:pt-20 lg:pb-28">
        <div>
          {/* the name is Latin in both languages: it keeps the Latin title face, whatever the page's language sets for titles */}
          <h1 lang="en" className="rise text-[clamp(2.6rem,6vw,4.4rem)]" style={{ fontFamily: "'Fraunces Variable', ui-serif, Georgia, serif", fontWeight: 560, letterSpacing: '-0.015em', lineHeight: 1.08 }}>
            AOS Signer
          </h1>
          <p className="rise mt-4 text-[clamp(1.3rem,2.4vw,1.7rem)] leading-snug font-medium text-forest" style={after(0.14)}>
            {t('signer.tagline')}
          </p>
          <p className="rise mt-6 max-w-xl text-lg text-ink-2" style={after(0.28)}>
            {t('signer.lead')}
          </p>
          <div className="rise mt-9" style={after(0.42)}>
            <a href="#download" className={buttonLook('solid', 'large')}>
              {t('signer.get')}
              <ArrowDown aria-hidden="true" />
            </a>
            {release && <p className="mt-4 text-sm text-ink-3">{t('signer.download.meta', { version: release.version, size: size(release.size) })}</p>}
          </div>
        </div>
        <div className="rise" style={after(0.3)}>
          <Shot name="seal" alt={t('signer.shot.seal')} />
        </div>
      </div>
    </section>
  )
}

function Does() {
  const { t } = useI18n()
  return (
    <section className="wrap py-20 lg:py-28">
      <div className="grid gap-14 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <div>
          <Reveal>
            <Heading title={t('signer.does')} />
          </Reveal>
          <ul className="mt-8">
            {[1, 2, 3, 4, 5].map((n, i) => (
              <Reveal as="li" key={n} delay={i * 0.08} className="py-5">
                <span className="reveal-line mb-5 block h-px bg-brass/55" style={after(0.1 + i * 0.08)} aria-hidden="true" />
                <h3 className="text-xl">{t(`signer.does.${n}` as Key)}</h3>
                <p className="mt-1.5 text-ink-2">{t(`signer.does.${n}.text` as Key)}</p>
              </Reveal>
            ))}
          </ul>
        </div>
        <Reveal as="figure" delay={0.15} className="self-start lg:sticky lg:top-28">
          <Shot name="request" alt={t('signer.shot.request')} />
          <figcaption className="mt-4 text-sm text-ink-3">{t('signer.shot.request.caption')}</figcaption>
        </Reveal>
      </div>
    </section>
  )
}

function Kept() {
  const { t } = useI18n()
  return (
    <section className="relative isolate overflow-hidden bg-night py-20 text-paper lg:py-28">
      <Rosette className="pointer-events-none absolute -end-52 -top-52 -z-10 text-brass opacity-35" size={680} />
      <div className="wrap">
        <Reveal>
          <Heading light title={t('signer.key')} />
        </Reveal>
        <ul className="mt-8 grid gap-x-16 md:grid-cols-2">
          {[1, 2, 3, 4].map((n, i) => (
            <Reveal as="li" key={n} delay={(i % 2) * 0.12} className="py-7">
              <span className="reveal-line mb-7 block h-px bg-brass-light/45" style={after(0.15 + (i % 2) * 0.12)} aria-hidden="true" />
              <h3 className="text-[1.35rem] text-paper">{t(`signer.key.${n}` as Key)}</h3>
              <p className="mt-2 max-w-md text-paper/70">{t(`signer.key.${n}.text` as Key)}</p>
            </Reveal>
          ))}
        </ul>
        <Reveal className="mt-6 max-w-2xl border-t border-white/12 pt-6">
          <p className="text-sm font-semibold text-paper">{t('signer.key.5')}</p>
          <p className="mt-1 text-paper/70">{t('signer.key.5.text')}</p>
        </Reveal>
      </div>
    </section>
  )
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-x-8 gap-y-1 py-3.5 sm:grid-cols-[9rem_minmax(0,1fr)]">
      <dt className="text-sm text-ink-3">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  )
}

function Get() {
  const { t } = useI18n()
  const size = useSize()
  const out = 'link inline-flex items-center gap-1 font-medium text-forest'
  return (
    <section id="download" className="wrap scroll-mt-24 pt-20 lg:pt-28">
      <Reveal>
        <Heading title={t('signer.get')} text={release ? t('signer.get.text') : undefined} />
      </Reveal>
      <div className="mt-12 grid gap-12 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:gap-16">
        <Reveal>
          {release ? (
            <>
              {/* the file and what lets a person check it, side by side: one is never offered without the other */}
              <div className="grid gap-x-8 gap-y-6 border-y border-paper-3 py-7 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-start">
                <div>
                  <a href={release.path} download={release.file} className={buttonLook('solid', 'large')}>
                    <Download aria-hidden="true" />
                    {t('signer.download')}
                  </a>
                  <p className="mt-3 max-w-56 text-sm text-ink-3">{t('signer.download.meta', { version: release.version, size: size(release.size) })}</p>
                </div>
                <CopyBox label={t('signer.sha.label')} text={release.sha256} wrap />
              </div>
              <div className="mt-7">
                <CopyBox label={t('signer.check')} text={`(Get-FileHash .\\${release.file} -Algorithm SHA256).Hash.ToLower()`} wrap />
                <p className="mt-2 text-sm text-ink-3">{t('signer.check.hint')}</p>
              </div>
              <p className="mt-6 text-ink-2">
                {t('signer.sha.proves')}{' '}
                <a href={`${REPOS.signer}/blob/main/CHECKSUMS`} target="_blank" rel="noreferrer" className={out}>
                  {t('signer.sha.listed')}
                  <ArrowUpRight className="size-4 rtl:-scale-x-100" aria-hidden="true" />
                </a>
              </p>
            </>
          ) : (
            <Notice title={t('signer.none')}>{t('signer.none.fix')}</Notice>
          )}
        </Reveal>
        <Reveal delay={0.15}>
          {release && (
            <Notice tone="pending" icon={TriangleAlert} title={t('signer.unsigned')} className="mb-8">
              {t('signer.unsigned.text')}
            </Notice>
          )}
          <dl className="divide-y divide-paper-3 border-y border-paper-3">
            {release && (
              <Row label={t('signer.file')}>
                <span className="mono text-[0.9rem] break-all">{release.file}</span>
              </Row>
            )}
            <Row label="Windows">{t('signer.requires')}</Row>
            <Row label={t('signer.linux')}>{t('signer.linux.text')}</Row>
            <Row label={t('signer.source')}>
              {t('signer.source.text')}{' '}
              <a href={REPOS.signer} target="_blank" rel="noreferrer" className={out}>
                {t('signer.source.link')}
                <ArrowUpRight className="size-4 rtl:-scale-x-100" aria-hidden="true" />
              </a>
            </Row>
          </dl>
        </Reveal>
      </div>
    </section>
  )
}

export default function Signer() {
  return (
    <>
      <Hero />
      <Does />
      <Kept />
      <Get />
    </>
  )
}
