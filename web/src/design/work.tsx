import { ArrowLeft, LogOut } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link, NavLink } from 'react-router-dom'

import { useI18n } from '@/lib/i18n'
import { Brand, LanguageSwitch } from '@/site/Shell'

import { Button, cx } from './ui'

// The pages a signed-in person works in: the account of a company and the
// administration of the directory. They are tools. Each says in its title what
// it is, shows the state first, and offers the one next action; a part of a
// page is set off by a rule, a list is a ruled table. Nothing here is drawn
// for its own sake.

/** The bar of a working page: the mark, the pages of the account, who is signed in, the way out. */
export function WorkShell({ label, nav, tabs, who, mail, onSignOut, children }: { label?: string; nav: string; tabs: { to: string; end?: boolean; text: string }[]; who?: string; mail: string; onSignOut: () => void; children: ReactNode }) {
  const { t } = useI18n()
  const tab = ({ isActive }: { isActive: boolean }) =>
    cx(
      'relative py-2 text-base font-medium whitespace-nowrap transition-colors after:absolute after:inset-x-0 after:bottom-0.5 after:h-px after:origin-left after:bg-current after:transition-transform after:duration-300 rtl:after:origin-right',
      isActive ? 'text-forest after:scale-x-100' : 'text-ink-2 after:scale-x-0 hover:text-ink hover:after:scale-x-100',
    )
  const links = tabs.map((x) => (
    <NavLink key={x.to} to={x.to} end={x.end} className={tab} viewTransition>
      {x.text}
    </NavLink>
  ))
  return (
    <div className="flex min-h-svh flex-col">
      <header className="border-b border-paper-3">
        <div className="wrap flex h-18 items-center gap-x-8">
          <div className="flex min-w-0 items-center gap-3">
            <Brand compact />
            {label && <span className="truncate border-s border-ink/15 ps-3 text-sm text-ink-2">{label}</span>}
          </div>
          <nav aria-label={nav} className="hidden items-center gap-6 lg:flex">
            {links}
          </nav>
          <div className="ms-auto flex min-w-0 items-center gap-3">
            <span className="hidden min-w-0 text-end text-sm leading-tight md:block">
              {who && (
                <span className="block truncate font-medium" dir="auto">
                  {who}
                </span>
              )}
              <span className="block truncate text-ink-3" dir="ltr">
                {mail}
              </span>
            </span>
            <LanguageSwitch />
            <Button variant="quiet" size="small" onClick={onSignOut} aria-label={t('action.signout')}>
              <LogOut className="rtl:-scale-x-100" aria-hidden="true" />
              <span className="hidden sm:inline">{t('action.signout')}</span>
            </Button>
          </div>
        </div>
        <nav aria-label={nav} className="wrap flex gap-6 overflow-x-auto border-t border-paper-3 py-1 lg:hidden">
          {links}
        </nav>
      </header>
      <main className="flex-1 pb-20">{children}</main>
    </div>
  )
}

const WIDTH = { text: 'max-w-4xl', wide: 'max-w-5xl', full: '' }

/** A working page: where it leads back to, its title, its state, its one action, then its parts. `dense` sets the title one size down, for the administration. */
export function Page({ title, state, lead, action, back, width = 'text', dense, children }: { title: string; state?: ReactNode; lead?: ReactNode; action?: ReactNode; back?: { to: string; text: string }; width?: keyof typeof WIDTH; dense?: boolean; children?: ReactNode }) {
  return (
    <div className={cx('wrap', WIDTH[width], dense ? 'pt-8' : 'pt-10 lg:pt-14')}>
      {back && (
        <Link to={back.to} viewTransition className="link mb-5 inline-flex items-center gap-1.5 text-sm text-ink-2">
          <ArrowLeft className="size-4 rtl:-scale-x-100" aria-hidden="true" />
          {back.text}
        </Link>
      )}
      <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <div className="min-w-0">
          <h1 className={dense ? 'text-heading' : 'text-title'} dir="auto">
            {title}
          </h1>
          {state && <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-1">{state}</div>}
          {lead && <p className="mt-3 max-w-2xl text-ink-2">{lead}</p>}
        </div>
        {action && <div className="flex flex-wrap gap-2">{action}</div>}
      </header>
      <div className={cx('grid', dense ? 'mt-7 gap-8' : 'mt-10 gap-10')}>{children}</div>
    </div>
  )
}

/** A part of a page, set off by a rule: its name, at most one sentence, what can be done to it. */
export function Section({ title, text, action, dense, className, children }: { title: string; text?: string; action?: ReactNode; dense?: boolean; className?: string; children?: ReactNode }) {
  return (
    <section className={cx('min-w-0 border-t border-ink/15', dense ? 'pt-5' : 'pt-8', className)}>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <h2 className={dense ? 'font-sans text-lead font-semibold tracking-normal' : 'text-heading'}>{title}</h2>
        {action}
      </div>
      {text && <p className="mt-2 max-w-2xl text-ink-2">{text}</p>}
      {children && <div className={dense ? 'mt-4' : 'mt-6'}>{children}</div>}
    </section>
  )
}

/**
 * A ruled table: a strong rule above, a fine one under each line, the names of
 * the columns in small letters. `cols` is the grid of a line from the width
 * where the columns stand side by side; narrower, a line stacks what it holds.
 */
export function Ruled({ head, cols, from = 'md', children, className }: { head?: string[]; cols?: string; from?: 'md' | 'lg'; children: ReactNode; className?: string }) {
  return (
    <div className={cx('border-t border-ink', className)}>
      {head && (
        // the names of the columns show from the width where `cols` sets them side by side, not before
        <div className={cx('hidden gap-x-6 border-b border-paper-3 py-2.5 text-sm text-ink-3', from === 'lg' ? 'lg:grid' : 'md:grid', cols)} aria-hidden="true">
          {head.map((h, i) => (
            <span key={i}>{h}</span>
          ))}
        </div>
      )}
      <ul>{children}</ul>
    </div>
  )
}
/** A line of a ruled table. */
export const LINE = 'border-b border-paper-3'

/** What is known of something, name beside value: read, not typed. */
export function Facts({ rows, className }: { rows: [string, ReactNode][]; className?: string }) {
  return (
    <dl className={cx('border-t border-ink', className)}>
      {rows.map(([name, value]) => (
        <div key={name} className={cx(LINE, 'grid gap-x-6 gap-y-0.5 py-2.5 sm:grid-cols-[minmax(0,13rem)_minmax(0,1fr)]')}>
          <dt className="text-sm text-ink-3 sm:pt-0.5">{name}</dt>
          <dd className="min-w-0 break-words">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** Nothing here yet: what that means, and what to do about it. */
export function Empty({ title, text, action, dense }: { title: string; text?: string; action?: ReactNode; dense?: boolean }) {
  if (dense) return <p className="border-t border-ink py-2.5 text-ink-3">{title}</p>
  return (
    <div className="border-y border-paper-3 py-8">
      <p className="font-medium">{title}</p>
      {text && <p className="mt-1 max-w-xl text-ink-2">{text}</p>}
      {action && <div className="mt-5 flex flex-wrap gap-2">{action}</div>}
    </div>
  )
}

/** Lines that are on their way: the same height as the lines to come, so that nothing moves when they arrive. */
export function Waiting({ lines = 3 }: { lines?: number }) {
  return (
    <div className="border-t border-ink" aria-hidden="true">
      {Array.from({ length: lines }, (_, i) => (
        <div key={i} className={cx(LINE, 'py-3')}>
          <div className="h-6 w-2/3 animate-pulse rounded-md bg-paper-2" />
        </div>
      ))}
    </div>
  )
}
