import { ArrowUpRight, Menu, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'

import { Rosette, Rule, Seal } from '@/design/motifs'
import { ButtonLink, cx } from '@/design/ui'
import { useI18n } from '@/lib/i18n'
import { useMe } from '@/lib/session'

/** Where the code is: the standard, this site with its key directory, and the desktop application. */
export const REPOS = {
  standard: 'https://github.com/algeria-open-standard/standard',
  directory: 'https://github.com/algeria-open-standard/directory',
  signer: 'https://github.com/algeria-open-standard/signer',
} as const
export const REPO = REPOS.standard

/** The mark and the name, together: the way back to the first page. Where a bar is crowded on a phone, `compact` keeps the mark alone there. */
export function Brand({ light, compact }: { light?: boolean; compact?: boolean }) {
  const { t, lang } = useI18n()
  return (
    <Link to="/" viewTransition className="group flex items-center gap-3" aria-label={t('brand.home')}>
      <Seal size={38} tone={light ? 'light' : 'forest'} drawn className="shrink-0 transition-transform duration-700 ease-(--ease-settle) group-hover:rotate-45" />
      <span className={cx('font-display text-[1.12rem] leading-none font-semibold whitespace-nowrap', compact && 'max-sm:hidden', lang === 'ar' ? '' : 'tracking-[-0.01em]', light ? 'text-paper' : 'text-ink')}>{lang === 'ar' ? 'المعيار الجزائري المفتوح' : 'Algeria Open Standard'}</span>
    </Link>
  )
}

export function LanguageSwitch({ light }: { light?: boolean }) {
  const { lang, setLang, t } = useI18n()
  const item = (code: 'en' | 'ar', label: string) => (
    <button
      type="button"
      onClick={() => setLang(code)}
      aria-pressed={lang === code}
      lang={code}
      className={cx('rounded-md px-2.5 py-1 text-sm font-medium transition-colors', lang === code ? (light ? 'bg-paper text-forest-deep' : 'bg-ink text-paper') : light ? 'text-paper/75 hover:text-paper' : 'text-ink-2 hover:text-ink')}
    >
      {label}
    </button>
  )
  return (
    <div role="group" aria-label={t('lang.label')} className={cx('flex items-center rounded-lg p-0.5 ring-1', light ? 'ring-white/20' : 'ring-ink/12')}>
      {item('en', 'EN')}
      {item('ar', 'ع')}
    </div>
  )
}

function Header() {
  const { t } = useI18n()
  const { data: me } = useMe()
  const [open, setOpen] = useState(false)
  const [scrolled, setScrolled] = useState(false)
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8)
    on()
    window.addEventListener('scroll', on, { passive: true })
    return () => window.removeEventListener('scroll', on)
  }, [])

  // a link of the menu: a line is drawn under it when the hand comes near, and stays under the page that is open
  const link = ({ isActive }: { isActive: boolean }) =>
    cx(
      'relative px-1 py-2 text-[0.95rem] font-medium transition-colors after:absolute after:inset-x-1 after:bottom-0.5 after:h-px after:origin-left after:bg-current after:transition-transform after:duration-300 rtl:after:origin-right',
      isActive ? 'text-forest after:scale-x-100' : 'text-ink-2 after:scale-x-0 hover:text-ink hover:after:scale-x-100',
    )
  const links = (
    <>
      <NavLink to="/directory" className={link} viewTransition>
        {t('nav.directory')}
      </NavLink>
      <NavLink to="/verify" className={link} viewTransition>
        {t('nav.verify')}
      </NavLink>
      <NavLink to="/signer" className={link} viewTransition>
        {t('nav.signer')}
      </NavLink>
      <a href={REPO} target="_blank" rel="noreferrer" className={cx(link({ isActive: false }), 'inline-flex items-center gap-1')}>
        {t('nav.spec')}
        <ArrowUpRight className="size-3.5 rtl:-scale-x-100" aria-hidden="true" />
      </a>
    </>
  )
  const account = me ? (
    <ButtonLink to="/account" size="small">
      {t('nav.space')}
    </ButtonLink>
  ) : (
    <>
      <ButtonLink to="/sign-in" variant="quiet" size="small">
        {t('nav.signin')}
      </ButtonLink>
      <ButtonLink to="/sign-up" size="small">
        {t('nav.signup')}
      </ButtonLink>
    </>
  )
  return (
    <header className={cx('sticky top-0 z-40 transition-[background-color,box-shadow] duration-300', scrolled || open ? 'bg-paper/92 shadow-[0_1px_0_var(--color-paper-3)] backdrop-blur-md' : 'bg-transparent')}>
      <div className="wrap flex h-18 items-center justify-between gap-4">
        <Brand />
        <nav aria-label={t('nav.label')} className="hidden items-center gap-6 lg:flex">
          {links}
        </nav>
        <div className="hidden items-center gap-2 lg:flex">
          <LanguageSwitch />
          {account}
        </div>
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls="menu" aria-label={t(open ? 'action.close' : 'nav.menu')} className="-me-2 rounded-lg p-2 lg:hidden">
          {open ? <X className="size-6" aria-hidden="true" /> : <Menu className="size-6" aria-hidden="true" />}
        </button>
      </div>
      {open && (
        <div id="menu" onClick={(e) => (e.target as HTMLElement).closest('a') && setOpen(false)} className="wrap rise grid gap-4 border-t border-paper-3 pt-3 pb-6 lg:hidden">
          <nav aria-label={t('nav.label')} className="grid justify-items-start gap-1">
            {links}
          </nav>
          <div className="flex flex-wrap items-center gap-2">
            {account}
            <span className="ms-auto">
              <LanguageSwitch />
            </span>
          </div>
        </div>
      )}
    </header>
  )
}

function Footer() {
  const { t } = useI18n()
  const link = 'text-paper/75 transition-colors hover:text-paper'
  return (
    <footer className="relative mt-24 overflow-hidden bg-night text-paper">
      <Rosette className="pointer-events-none absolute -end-40 -bottom-56 text-brass opacity-40" size={620} />
      <div className="wrap relative grid gap-12 py-16 sm:grid-cols-2 lg:grid-cols-[1.5fr_1fr_1fr_1fr]">
        <div>
          <Brand light />
          <p className="mt-5 max-w-sm text-paper/70">{t('footer.about')}</p>
        </div>
        <nav aria-label={t('footer.site')} className="grid content-start justify-items-start gap-2.5">
          <p className="mb-1 font-semibold">{t('footer.site')}</p>
          <Link to="/directory" className={link}>
            {t('nav.directory')}
          </Link>
          <Link to="/verify" className={link}>
            {t('nav.verify')}
          </Link>
          <Link to="/share" className={link}>
            {t('nav.share')}
          </Link>
          <Link to="/signer" className={link}>
            {t('nav.signer')}
          </Link>
          <Link to="/sign-up" className={link}>
            {t('nav.signup')}
          </Link>
          <Link to="/sign-in" className={link}>
            {t('nav.signin')}
          </Link>
        </nav>
        <nav aria-label={t('footer.standard')} className="grid content-start justify-items-start gap-2.5">
          <p className="mb-1 font-semibold">{t('footer.standard')}</p>
          <a href={`${REPO}/blob/main/formats/hr/README.md`} target="_blank" rel="noreferrer" className={link}>
            {t('footer.hr')}
          </a>
          <a href={`${REPO}/blob/main/process/README.md`} target="_blank" rel="noreferrer" className={link}>
            {t('footer.method')}
          </a>
          <a href={`${REPO}/blob/main/SECURITY.md`} target="_blank" rel="noreferrer" className={link}>
            {t('footer.security')}
          </a>
        </nav>
        <nav aria-label={t('footer.code')} className="grid content-start justify-items-start gap-2.5">
          <p className="mb-1 font-semibold">{t('footer.code')}</p>
          <a href={REPOS.standard} target="_blank" rel="noreferrer" className={link}>
            {t('footer.code.standard')}
          </a>
          <a href={REPOS.directory} target="_blank" rel="noreferrer" className={link}>
            {t('footer.code.directory')}
          </a>
          <a href={REPOS.signer} target="_blank" rel="noreferrer" className={link} lang="en">
            AOS Signer
          </a>
        </nav>
      </div>
      <div className="wrap relative">
        <Rule light />
        <div className="flex flex-wrap items-center justify-between gap-3 py-6 text-sm text-paper/55">
          <p>{t('footer.status')}</p>
          <p>{t('footer.licence')}</p>
        </div>
      </div>
    </footer>
  )
}

/** A keyboard user reaches the page without walking the menu. */
function SkipText() {
  const { t } = useI18n()
  return <>{t('nav.skip')}</>
}

export default function Shell() {
  const { pathname } = useLocation()
  // a page opens at its top; scrollTo answers with a promise in recent browsers, which an effect must not hand back
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])
  return (
    <div className="flex min-h-svh flex-col">
      <a href="#content" className="sr-only focus:not-sr-only focus:absolute focus:start-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-ink focus:px-4 focus:py-2 focus:text-paper">
        <SkipText />
      </a>
      <Header />
      <main id="content" className="flex-1">
        <Outlet />
      </main>
      <Footer />
    </div>
  )
}
