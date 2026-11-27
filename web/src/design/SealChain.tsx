import { Check } from 'lucide-react'
import { useEffect, useState } from 'react'

import { useI18n } from '@/lib/i18n'

import { khatamPath } from './motifs'
import { prefersStill } from './motion'

/*
 * The picture of the standard, played as it happens in life: a file gains a
 * segment, the company that wrote it sets its seal in red wax, the digest of
 * that segment is written into the next one, and so on. Then the whole file is
 * read from top to bottom and found sound. It starts again after a pause.
 */

const SEGMENTS = [
  { name: 'SARL Atlas Conseil', years: '2023-2026', digest: '5fd9dd53…c1a7' },
  { name: 'EURL Numidia Tech', years: '2026-2028', digest: 'eecbecf9…07b2' },
  { name: 'SPA Tassili Énergie', years: '2028-', digest: null },
]
// how long each moment lasts, in milliseconds: nothing, three seals, the reading, the verdict held
const BEATS = [500, 1100, 1100, 1100, 1500, 5200]
const READING = 4
const VERIFIED = 5

function Wax() {
  return (
    <span className="stamp relative grid size-14 shrink-0 place-items-center rounded-full bg-wax shadow-(--shadow-seal) sm:size-16">
      <svg viewBox="0 0 64 64" className="size-full" aria-hidden="true">
        <circle cx="32" cy="32" r="27" fill="none" stroke="#fff" strokeOpacity="0.35" />
        <path d={khatamPath(32, 32, 20)} fill="none" stroke="#fff" strokeOpacity="0.92" strokeWidth="2.2" strokeLinejoin="round" />
        <path d={khatamPath(32, 32, 9, Math.PI / 8)} fill="#fff" fillOpacity="0.9" />
      </svg>
    </span>
  )
}

export function SealChain() {
  const { t } = useI18n()
  // who asked for less motion sees the finished file, and it stays
  const [beat, setBeat] = useState(() => (prefersStill() ? VERIFIED : 0))
  useEffect(() => {
    if (prefersStill()) return
    const timer = window.setTimeout(() => setBeat((b) => (b + 1) % BEATS.length), BEATS[beat])
    return () => window.clearTimeout(timer)
  }, [beat])

  return (
    <figure className="relative mx-auto w-full max-w-md" aria-label={t('home.figure')}>
      <div className="card relative overflow-hidden p-0">
        <div className="flex items-center justify-between gap-3 border-b border-paper-3 bg-paper-2/70 px-5 py-3">
          <span className="mono text-[0.8rem] font-medium text-ink-2">amine-benali.hr</span>
          <span className={`inline-flex items-center gap-1.5 text-xs font-medium text-forest transition-opacity duration-500 ${beat === VERIFIED ? 'opacity-100' : 'opacity-0'}`}>
            <Check className="size-3.5" aria-hidden="true" />
            {t('home.figure.verified')}
          </span>
        </div>
        <ol className="relative px-5 py-2">
          {/* the reading: a band that passes over the whole file */}
          {beat === READING && <span className="pointer-events-none absolute inset-x-0 top-0 z-10 h-12 bg-linear-to-b from-forest/0 via-forest/12 to-forest/0" style={{ animation: 'scan 1.5s linear both' }} aria-hidden="true" />}
          {SEGMENTS.map((s, i) => {
            const sealed = beat > i
            const linked = beat > i + 1
            return (
              <li key={s.name} className={`relative flex items-center gap-4 py-4 transition-opacity duration-500 ${beat >= i ? 'opacity-100' : 'opacity-30'}`}>
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-ink-3">
                    {t('home.figure.segment')} {i + 1}
                  </p>
                  <p className="truncate font-semibold" dir="ltr">
                    {s.name}
                  </p>
                  <p className="text-sm text-ink-3" dir="ltr">
                    {s.years}
                  </p>
                  {s.digest && (
                    <p className={`mono mt-1.5 inline-block rounded-md bg-paper-2 px-1.5 py-0.5 text-[0.7rem] text-ink-2 transition-opacity duration-500 ${linked ? 'opacity-100' : 'opacity-0'}`}>sha-256:{s.digest}</p>
                  )}
                </div>
                <span className="relative grid size-14 shrink-0 place-items-center sm:size-16">
                  {/* the link down to the next seal, drawn once that seal is set */}
                  {i < SEGMENTS.length - 1 && <span className={`absolute top-full left-1/2 h-9 w-px origin-top border-s border-dashed border-brass transition-transform duration-500 ${linked ? 'scale-y-100' : 'scale-y-0'}`} aria-hidden="true" />}
                  {sealed ? <Wax /> : <span className="size-12 rounded-full border border-dashed border-ink/15 sm:size-14" aria-hidden="true" />}
                </span>
              </li>
            )
          })}
        </ol>
      </div>
      <figcaption className="mt-4 text-center text-sm text-ink-3">{t('home.figure.caption')}</figcaption>
    </figure>
  )
}
