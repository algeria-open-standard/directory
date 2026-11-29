import { ArrowUpRight, Download, TriangleAlert } from 'lucide-react'
import type { CSSProperties } from 'react'

import { buttonLook, CopyBox, Notice } from '@/design/ui'
import { signerRelease as release } from '@/generated/signer'
import type { Key } from '@/i18n/en'
import { useI18n } from '@/lib/i18n'

import { REPOS } from './Shell'

// The page of AOS Signer, the desktop application: what it is, the one place
// to download it with what lets a person check the file beside it, what it
// does, and where the key lives. The picture is the application itself. The
// version, the size and the SHA-256 are measured on the file the site serves
// (scripts/signer-release.mjs), never typed here.

const after = (seconds: number) => ({ ['--delay' as string]: `${seconds}s` }) as CSSProperties
const out = 'link inline-flex items-center gap-1 font-medium text-forest'

function useSize() {
  const { lang } = useI18n()
  return (bytes: number) => `${new Intl.NumberFormat(lang === 'ar' ? 'ar-DZ' : 'en-GB', { maximumFractionDigits: 1 }).format(bytes / 1_048_576)} ${lang === 'ar' ? 'ميغابايت' : 'MB'}`
}

function Hero() {
  const { t, lang } = useI18n()
  return (
    <section className="wrap grid items-center gap-x-10 gap-y-10 pt-10 pb-14 lg:grid-cols-12 lg:pt-16 lg:pb-16">
      <div className="lg:col-span-5">
        {/* the name is Latin in both languages: it keeps the Latin title face, whatever the page's language sets for titles */}
        <h1 lang="en" className="rise text-title" style={{ fontFamily: "'Fraunces Variable', ui-serif, Georgia, serif", fontWeight: 560, letterSpacing: '-0.015em' }}>
          AOS Signer
        </h1>
        <p className="rise mt-5 max-w-md text-lead text-ink-2" style={after(0.12)}>
          {t('signer.lead')}
        </p>
      </div>
      <div className="rise lg:col-span-7" style={after(0.2)}>
        <img src={`/signer/read-${lang}.png`} alt={t('signer.shot')} width={1120} height={740} className="h-auto w-full rounded-(--radius-card) border border-paper-3 shadow-(--shadow-card)" />
      </div>
    </section>
  )
}

/** The file and what lets a person check it, side by side: one is never offered without the other. */
function Get() {
  const { t } = useI18n()
  const size = useSize()
  return (
    <section id="download" className="scroll-mt-20 bg-paper-2">
      <div className="wrap py-14 lg:py-16">
        {release ? (
          <div className="grid gap-x-10 gap-y-8 lg:grid-cols-12">
            <div className="lg:col-span-4">
              <a href={release.path} download={release.file} className={buttonLook('solid', 'large')}>
                <Download aria-hidden="true" />
                {t('signer.download')}
              </a>
              <p className="mt-3 text-sm text-ink-2">{t('signer.download.meta', { version: release.version, size: size(release.size) })}</p>
              <p className="mt-1 text-sm text-ink-3">{t('signer.requires')}</p>
            </div>
            <div className="min-w-0 lg:col-span-8">
              <h2 className="text-heading">{t('signer.get')}</h2>
              <div className="mt-5 grid gap-5">
                <CopyBox label={t('signer.sha.label')} text={release.sha256} wrap />
                <CopyBox label={t('signer.check')} text={`(Get-FileHash .\\${release.file} -Algorithm SHA256).Hash.ToLower()`} wrap />
              </div>
              <p className="mt-4 text-ink-2">
                {t('signer.sha.proves')}{' '}
                <a href={`${REPOS.signer}/blob/main/CHECKSUMS`} target="_blank" rel="noreferrer" className={out}>
                  {t('signer.sha.listed')}
                  <ArrowUpRight className="size-4 rtl:-scale-x-100" aria-hidden="true" />
                </a>
              </p>
              <Notice tone="pending" icon={TriangleAlert} title={t('signer.unsigned')} className="mt-6">
                {t('signer.unsigned.text')}
              </Notice>
            </div>
          </div>
        ) : (
          <Notice title={t('signer.none')}>{t('signer.none.fix')}</Notice>
        )}
        <dl className="mt-10 grid gap-x-10 gap-y-3 border-t border-ink/15 pt-5 text-sm sm:grid-cols-2 lg:grid-cols-12">
          <div className="flex gap-3 lg:col-span-4">
            <dt className="text-ink-3">{t('signer.linux')}</dt>
            <dd>{t('signer.linux.text')}</dd>
          </div>
          <div className="flex gap-3 lg:col-span-8">
            <dt className="text-ink-3">{t('signer.source')}</dt>
            <dd>
              <a href={REPOS.signer} target="_blank" rel="noreferrer" className={out}>
                {t('signer.source.link')}
                <ArrowUpRight className="size-4 rtl:-scale-x-100" aria-hidden="true" />
              </a>
            </dd>
          </div>
        </dl>
      </div>
    </section>
  )
}

function Lines({ title, keys }: { title: string; keys: Key[] }) {
  const { t } = useI18n()
  return (
    <div>
      <h2 className="text-heading">{title}</h2>
      <ul className="mt-5 border-t border-ink">
        {keys.map((key) => (
          <li key={key} className="border-b border-paper-3 py-3.5">
            {t(key)}
          </li>
        ))}
      </ul>
    </div>
  )
}

function About() {
  const { t } = useI18n()
  return (
    <section className="wrap grid gap-x-10 gap-y-12 pt-14 lg:grid-cols-12 lg:pt-16">
      <div className="lg:col-span-7">
        <Lines title={t('signer.does')} keys={['signer.does.1', 'signer.does.2', 'signer.does.3', 'signer.does.4']} />
      </div>
      <div className="lg:col-span-5">
        <Lines title={t('signer.key')} keys={['signer.key.1', 'signer.key.2']} />
      </div>
    </section>
  )
}

export default function Signer() {
  return (
    <>
      <Hero />
      <Get />
      <About />
    </>
  )
}
