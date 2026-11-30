import { Check } from 'lucide-react'

import { standard } from '@/generated/standard'
import type { Key } from '@/i18n/en'
import { useI18n } from '@/lib/i18n'

import { GuillocheBand, GuillocheRing, khatamPath } from './motifs'
import { Status } from './ui'

/*
 * The picture of the standard: one business document, sealed.
 *
 * It is the example invoice the standard publishes, drawn from its file
 * (scripts/sync-standard.mjs reads it; nothing of it is typed here): who sells,
 * who buys, two lines, the tax, the total. Where a company would press its
 * round stamp, its seal is set in red wax, the name of the company running
 * around it as it does on a stamp. Under the sheet, what a reader finds of the
 * file, in the words of the standard.
 *
 * The sheet is written as such an invoice is in Algeria: in French on the
 * English page, in Arabic on the Arabic one. Its labels belong to the
 * document, not to the site, and so they live here and not in src/i18n.
 *
 * It is a plate, as in a printed report, and it does not move: it is drawn
 * here, and not kept as a picture file, so that it stays sharp at any size,
 * follows the language of the page and never drifts from the example.
 */

const invoice = standard.invoice

const SHEET = {
  fr: { lang: 'fr', locale: 'fr-DZ', title: 'Facture', client: 'Client', designation: 'Désignation', quantity: 'Qté', amount: 'Montant', net: 'Total HT', vat: 'TVA', gross: 'Total TTC', currency: 'DA', nif: 'NIF', rc: 'RC' },
  ar: { lang: 'ar', locale: 'ar-DZ', title: 'فاتورة', client: 'الزبون', designation: 'البيان', quantity: 'الكمية', amount: 'المبلغ', net: 'المجموع خارج الرسم', vat: 'الرسم على القيمة المضافة', gross: 'المجموع بكل الرسوم', currency: 'دج', nif: 'ر.ت.ج', rc: 'س.ت' },
} as const

const FINDINGS: [Key, Key][] = [
  ['answer.integrity', 'answer.intact'],
  ['answer.chain', 'answer.complete'],
  ['answer.origin', 'answer.known'],
]

/** The seal of the issuer, as a company's round stamp is made: an engraved ring, the name around, and the wax at its heart. */
function IssuerSeal({ name }: { name: string }) {
  const c = 68
  const ring = 41
  return (
    <span className="relative block size-34">
      <svg viewBox="0 0 136 136" className="size-full" aria-hidden="true">
        <circle cx={c} cy={c} r="65" fill="#fff" />
        <g className="text-brass">
          <circle cx={c} cy={c} r="65" fill="none" stroke="currentColor" strokeWidth="0.7" />
          <GuillocheRing cx={c} cy={c} r={57.5} depth={5.5} />
          <circle cx={c} cy={c} r="50" fill="none" stroke="currentColor" strokeWidth="0.7" />
        </g>
        <defs>
          <path id="issuer-ring" d={`M${c - ring} ${c}A${ring} ${ring} 0 1 1 ${c + ring} ${c}A${ring} ${ring} 0 1 1 ${c - ring} ${c}`} />
        </defs>
        <text fill="var(--color-wax-deep)" fontFamily="var(--font-sans)" fontSize="6.4" fontWeight="600" letterSpacing="0.6" direction="ltr">
          <textPath href="#issuer-ring" textLength={2 * Math.PI * ring - 4} lengthAdjust="spacing">
            {name}
          </textPath>
        </text>
      </svg>
      {/* a little askew, as a hand sets it */}
      <span className="absolute inset-0 m-auto grid size-16 -rotate-[8deg] place-items-center rounded-full bg-wax shadow-(--shadow-seal)">
        <svg viewBox="0 0 64 64" className="size-full" aria-hidden="true">
          <circle cx="32" cy="32" r="27" fill="none" stroke="#fff" strokeOpacity="0.35" />
          <path d={khatamPath(32, 32, 20)} fill="none" stroke="#fff" strokeOpacity="0.92" strokeWidth="2.2" strokeLinejoin="round" />
          <path d={khatamPath(32, 32, 9, Math.PI / 8)} fill="#fff" fillOpacity="0.9" />
        </svg>
      </span>
    </span>
  )
}

export function SealedInvoice() {
  const { t, lang } = useI18n()
  const ar = lang === 'ar'
  const sheet = ar ? SHEET.ar : SHEET.fr
  const money = (value: string) => new Intl.NumberFormat(sheet.locale, { minimumFractionDigits: 2 }).format(Number(value))
  const date = new Intl.DateTimeFormat(sheet.locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${invoice.issuedOn}T00:00:00Z`))
  const { seller, buyer } = invoice
  // around the seal, the name runs in Latin capitals in both languages, as on the stamp of the company
  const around = `${seller.name} · ${seller.commune} · `.toUpperCase()
  const digest = `${invoice.digest.slice(0, 16)}…${invoice.digest.slice(-4)}`

  return (
    <figure className="mx-auto w-full max-w-[31rem]" aria-label={t('home.figure')}>
      <div className="relative">
        <div className="border border-paper-3 bg-white shadow-(--shadow-card)" lang={sheet.lang}>
          <GuillocheBand className="block text-brass" />
          <div className="px-5 pt-5 pb-6 sm:px-7">
            <div className="flex items-start justify-between gap-4">
              <p className="font-display text-heading font-[560] tracking-[0.03em] uppercase rtl:font-semibold rtl:tracking-normal">{sheet.title}</p>
              <p className="text-end text-sm text-ink-2">
                <span className="mono block font-medium text-ink">{invoice.number}</span>
                {date}
              </p>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-x-6 text-sm">
              <div>
                <p className="font-semibold">{ar ? seller.nameAr : seller.name}</p>
                <p className="text-ink-2">{ar ? seller.communeAr : seller.commune}</p>
                <p className="mt-1.5 text-ink-3">
                  {sheet.nif} <span className="mono">{seller.nif}</span>
                </p>
                <p className="text-ink-3">
                  {sheet.rc} <span className="mono">{seller.rc}</span>
                </p>
              </div>
              <div>
                <p className="text-ink-3">{sheet.client}</p>
                <p className="font-semibold">{ar ? buyer.nameAr : buyer.name}</p>
                <p className="text-ink-2">{ar ? buyer.communeAr : buyer.commune}</p>
              </div>
            </div>

            <table className="mt-5 w-full text-sm">
              <thead>
                <tr className="border-y border-ink text-ink-3">
                  <th className="py-1.5 text-start font-normal">{sheet.designation}</th>
                  <th className="px-3 py-1.5 text-center font-normal">{sheet.quantity}</th>
                  <th className="py-1.5 text-end font-normal">{sheet.amount}</th>
                </tr>
              </thead>
              <tbody>
                {invoice.lines.map((line) => (
                  <tr key={line.designation} className="border-b border-paper-3 align-top">
                    <td className="py-2">{ar ? line.designationAr : line.designation}</td>
                    <td className="px-3 py-2 text-center tabular-nums">{line.quantity}</td>
                    <td className="py-2 text-end whitespace-nowrap tabular-nums">{money(line.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* the totals stand at the end of the sheet; before them, the place of the stamp */}
            <div className="mt-4 flex justify-end sm:ps-36 rtl:ps-32">
              <dl className="grid grid-cols-[auto_auto] gap-x-5 text-sm">
                <dt className="py-0.5 text-ink-3 ltr:whitespace-nowrap">{sheet.net}</dt>
                <dd className="py-0.5 text-end tabular-nums">{money(invoice.totals.excludingTax)}</dd>
                <dt className="py-0.5 text-ink-3 ltr:whitespace-nowrap">
                  {sheet.vat} {invoice.vatRate} %
                </dt>
                <dd className="py-0.5 text-end tabular-nums">{money(invoice.totals.tax)}</dd>
                <dt className="mt-1 border-t border-ink pt-1.5 font-semibold ltr:whitespace-nowrap">{sheet.gross}</dt>
                <dd className="mt-1 border-t border-ink pt-1.5 text-end font-semibold whitespace-nowrap tabular-nums">
                  {money(invoice.totals.includingTax)} {sheet.currency}
                </dd>
              </dl>
            </div>
          </div>
        </div>
        <div className="absolute -start-2 -bottom-9 sm:start-4">
          <IssuerSeal name={around} />
        </div>
      </div>

      {/* what a reader says of this file, in the words of the standard */}
      <div className="mt-14">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 border-b border-ink pb-2">
          <span className="mono text-sm font-medium">{invoice.file}</span>
          <Status tone="ok" icon={Check}>
            {t('home.figure.verified')}
          </Status>
        </div>
        <dl className="grid grid-cols-3 gap-x-4">
          {FINDINGS.map(([question, answer]) => (
            <div key={question} className="border-b border-paper-3 py-2.5">
              <dt className="text-sm text-ink-3">{t(question)}</dt>
              <dd className="font-medium text-forest">{t(answer)}</dd>
            </div>
          ))}
        </dl>
        <p className="mono mt-2.5 text-sm text-ink-3">
          {digest}
        </p>
      </div>
      <figcaption className="mt-3 text-sm text-ink-3">{t('home.figure.caption')}</figcaption>
    </figure>
  )
}
