import { ArrowUpRight, Menu, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'

import { Mark } from '@/design/motifs'
import { ButtonLink, GitHubMark, cx } from '@/design/ui'
import { useI18n } from '@/lib/i18n'
import { useMe } from '@/lib/session'

/** Where the code is: the standard, this site with its key directory, and the desktop application. */
export const REPOS = {
  standard: 'https://github.com/algeria-open-standard/standard',
  directory: 'https://github.com/algeria-open-standard/directory',
  signer: 'https://github.com/algeria-open-standard/signer',
} as const
export const REPO = REPOS.standard
/** The project on GitHub: all of its repositories. */
export const GITHUB = 'https://github.com/algeria-open-standard'

/** The mark and the name, together: the way back to the first page. Where a bar is crowded on a phone, `compact` keeps the mark alone there. */
export function Brand({ light, compact }: { light?: boolean; compact?: boolean }) {
  const { t, lang } = useI18n()
  return (
    <Link to="/" viewTransition className="group flex items-center gap-3" aria-label={t('brand.home')}>
      {/* a quarter of a half turn brings each square onto the other: the mark turns into itself */}
      <Mark size={38} tone={light ? 'light' : 'forest'} className="shrink-0 transition-transform duration-700 ease-(--ease-settle) group-hover:rotate-45" />
      <span className={cx('font-display text-lead leading-none font-semibold whitespace-nowrap', compact && 'max-sm:hidden', lang === 'ar' ? '' : 'tracking-[-0.01em]', light ? 'text-paper' : 'text-ink')}>{lang === 'ar' ? 'المعيار الجزائري المفتوح' : 'Algeria Open Standard'}</span>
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
      'relative px-1 py-2 text-base font-medium transition-colors after:absolute after:inset-x-1 after:bottom-0.5 after:h-px after:origin-left after:bg-current after:transition-transform after:duration-300 rtl:after:origin-right',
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
  // the code of the project, one press away from every page
  const github = (
    <a href={GITHUB} target="_blank" rel="noreferrer" aria-label={t('nav.github')} title={t('nav.github')} className="grid size-9 place-items-center rounded-control text-ink-2 transition-colors hover:bg-ink/[0.06] hover:text-ink">
      <GitHubMark className="size-5" />
    </a>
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
          {github}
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
            <span className="ms-auto flex items-center gap-2">
              {github}
              <LanguageSwitch />
            </span>
          </div>
        </div>
      )}
    </header>
  )
}

/** The foot of every page: what the project is, then where things are, in three columns: the tools, the standard, the project and its code. */
function Footer() {
  const { t } = useI18n()
  const link = 'inline-flex items-center gap-1 text-paper/75 transition-colors hover:text-paper'
  const doc = (file: string) => `${REPO}/blob/main/${file}`
  // a place of the site, or an address outside it, which says so with an arrow
  const columns: { title: string; links: { text: string; to: string; latin?: boolean }[] }[] = [
    {
      title: t('footer.col.tools'),
      links: [
        { text: t('home.cta.verify'), to: '/verify' },
        { text: t('nav.share'), to: '/share' },
        { text: 'AOS Signer', to: '/signer', latin: true },
        { text: t('tools.directory'), to: '/directory' },
      ],
    },
    {
      title: t('footer.col.standard'),
      links: [
        { text: t('footer.spec'), to: `${REPO}/tree/main/spec` },
        { text: t('footer.formats'), to: `${REPO}/tree/main/formats` },
        { text: t('footer.process'), to: doc('process/README.md') },
        { text: t('footer.governance'), to: doc('GOVERNANCE.md') },
      ],
    },
    {
      title: t('footer.col.project'),
      links: [
        { text: t('footer.contribute'), to: doc('CONTRIBUTING.md') },
        { text: t('footer.security'), to: doc('SECURITY.md') },
        { text: t('footer.code.directory'), to: REPOS.directory },
        { text: 'AOS Signer', to: REPOS.signer, latin: true },
      ],
    },
  ]
  return (
    <footer className="mt-16 bg-night text-paper print:hidden">
      <div className="wrap grid gap-x-10 gap-y-10 py-14 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.6fr)_repeat(3,minmax(0,1fr))]">
        <div className="sm:col-span-2 lg:col-span-1">
          <Brand light />
          <p className="mt-4 max-w-sm text-paper/70">{t('footer.about')}</p>
          <a href={GITHUB} target="_blank" rel="noreferrer" className={cx(link, 'mt-5 gap-2 font-medium')}>
            <GitHubMark className="size-5" />
            {t('nav.github')}
          </a>
        </div>
        {columns.map((column) => (
          <nav key={column.title} aria-label={column.title}>
            <h2 className="font-sans text-sm font-semibold tracking-normal text-paper">{column.title}</h2>
            <ul className="mt-4 grid gap-2.5">
              {column.links.map((item) => (
                <li key={item.to}>
                  {/^https?:/.test(item.to) ? (
                    <a href={item.to} target="_blank" rel="noreferrer" className={link} lang={item.latin ? 'en' : undefined}>
                      {item.text}
                      <ArrowUpRight className="size-3.5 rtl:-scale-x-100" aria-hidden="true" />
                    </a>
                  ) : (
                    <Link to={item.to} viewTransition className={link} lang={item.latin ? 'en' : undefined}>
                      {item.text}
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className="wrap flex flex-wrap items-center justify-between gap-x-10 gap-y-4 border-t border-paper/10 py-5">
        <p className="text-sm text-paper/55">{t('footer.licence')}</p>
        <LanguageSwitch light />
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
