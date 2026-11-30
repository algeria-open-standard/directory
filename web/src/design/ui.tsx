import { Check, Copy, LoaderCircle, X, type LucideIcon } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ComponentProps, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'

import { useI18n } from '@/lib/i18n'

// The few parts every screen is made of. Only what acts looks like a button;
// a state is a word with its sign, never a pill that could be pressed.
// Two radii and no other: `control` for what is pressed or typed in, `card`
// for what holds content.

export const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ')

type Variant = 'solid' | 'outline' | 'quiet' | 'light' | 'danger'
const VARIANT: Record<Variant, string> = {
  solid: 'bg-forest text-paper hover:bg-forest-deep shadow-[inset_0_1px_0_rgb(255_255_255/0.14)]',
  outline: 'border border-ink/20 bg-white/70 text-ink hover:border-ink/45 hover:bg-white',
  quiet: 'text-ink hover:bg-ink/[0.06]',
  light: 'bg-paper text-forest-deep hover:bg-white',
  danger: 'bg-wax text-white hover:bg-wax-deep',
}
const SIZE = { small: 'h-9 px-3.5 text-sm gap-1.5', medium: 'h-11 px-5 text-base gap-2', large: 'h-13 px-7 text-base gap-2.5' }
const BASE = 'inline-flex shrink-0 items-center justify-center rounded-control font-medium whitespace-nowrap transition-[background-color,border-color,transform] duration-200 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-[1.1em] [&_svg]:shrink-0'

interface Look {
  variant?: Variant
  size?: keyof typeof SIZE
  className?: string
}

export function Button({ variant = 'solid', size = 'medium', busy, className, children, ...rest }: Look & { busy?: boolean } & ComponentProps<'button'>) {
  return (
    <button type="button" {...rest} disabled={rest.disabled || busy} className={cx(BASE, VARIANT[variant], SIZE[size], className)}>
      {busy && <LoaderCircle className="animate-spin" aria-hidden="true" />}
      {children}
    </button>
  )
}

/** The look of a button, for the rare link that is neither a route nor an outside address: a download, a place lower on the page. */
export const buttonLook = (variant: Variant = 'solid', size: keyof typeof SIZE = 'medium', className?: string) => cx(BASE, VARIANT[variant], SIZE[size], className)

/** The same look for what leads somewhere: a route of the site, or an address outside it. */
export function ButtonLink({ to, variant = 'solid', size = 'medium', className, children }: Look & { to: string; children: ReactNode }) {
  const look = cx(BASE, VARIANT[variant], SIZE[size], className)
  return /^https?:/.test(to) ? (
    <a href={to} target="_blank" rel="noreferrer" className={look}>
      {children}
    </a>
  ) : (
    <Link to={to} className={look} viewTransition>
      {children}
    </Link>
  )
}

// ---- forms -------------------------------------------------------------------------------

const INPUT = 'w-full rounded-control border border-ink/20 bg-white px-3.5 text-base text-ink transition-[border-color,box-shadow] placeholder:text-ink-3/70 hover:border-ink/40 focus:border-forest focus:outline-none focus:ring-4 focus:ring-forest/12 aria-[invalid=true]:border-wax aria-[invalid=true]:ring-wax/10 disabled:bg-paper-2 disabled:text-ink-3'

/** A field: its label always visible, what to write under it, and what is wrong, in the place of the hint, when something is. */
export function Field({ label, hint, error, optional, children }: { label: string; hint?: string; error?: string; optional?: boolean; children: (props: { id: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean }) => ReactNode }) {
  const id = useId()
  const { t } = useI18n()
  const about = error ? `${id}-e` : hint ? `${id}-h` : undefined
  return (
    <div className="grid content-start gap-1.5">
      <label htmlFor={id} className="flex items-baseline justify-between gap-3 text-sm font-medium text-ink">
        {label}
        {optional && <span className="text-sm font-normal text-ink-3">{t('form.optional')}</span>}
      </label>
      {children({ id, 'aria-describedby': about, 'aria-invalid': error ? true : undefined })}
      {error ? (
        <p id={`${id}-e`} role="alert" className="text-sm text-wax-deep">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-h`} className="text-sm text-ink-3">
          {hint}
        </p>
      ) : null}
    </div>
  )
}

export function Input({ className, ...rest }: ComponentProps<'input'>) {
  return <input {...rest} className={cx(INPUT, 'h-11', className)} />
}
export function TextArea({ className, ...rest }: ComponentProps<'textarea'>) {
  return <textarea {...rest} className={cx(INPUT, 'min-h-28 py-2.5 leading-relaxed', className)} />
}
export function Select({ className, children, ...rest }: ComponentProps<'select'>) {
  return (
    <select {...rest} className={cx(INPUT, 'h-11 appearance-none bg-[length:1rem] bg-[position:right_0.9rem_center] bg-no-repeat pe-10 rtl:bg-[position:left_0.9rem_center]', className)} style={{ backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none' stroke='%233b4a42' stroke-width='1.6'%3E%3Cpath d='M4 6l4 4 4-4'/%3E%3C/svg%3E")` }}>
      {children}
    </select>
  )
}

// ---- states and notices ------------------------------------------------------------------

export type Tone = 'ok' | 'pending' | 'alert' | 'neutral'
const TONE: Record<Tone, string> = { ok: 'text-forest', pending: 'text-honey', alert: 'text-wax-deep', neutral: 'text-ink-3' }

/** A state: a sign and a word. It does nothing when pressed, and does not look as if it did. */
export function Status({ tone = 'neutral', icon: Icon, children, className }: { tone?: Tone; icon?: LucideIcon; children: ReactNode; className?: string }) {
  return (
    <span className={cx('inline-flex items-center gap-1.5 text-sm font-medium whitespace-nowrap', TONE[tone], className)}>
      {Icon && <Icon className="size-4 shrink-0" aria-hidden="true" />}
      {children}
    </span>
  )
}

const NOTICE: Record<Tone, string> = {
  ok: 'border-forest/25 bg-forest-pale/60 text-forest-deep',
  pending: 'border-honey/25 bg-honey-pale text-[#6b4700]',
  alert: 'border-wax/25 bg-wax-pale text-wax-deep',
  neutral: 'border-ink/10 bg-paper-2 text-ink-2',
}

/** A notice: what happened, and what makes it right. Never a bare warning. */
export function Notice({ tone = 'neutral', icon: Icon, title, children, className }: { tone?: Tone; icon?: LucideIcon; title?: string; children?: ReactNode; className?: string }) {
  return (
    <div role={tone === 'alert' ? 'alert' : 'status'} className={cx('flex gap-3 rounded-card border px-4 py-3.5 text-base', NOTICE[tone], className)}>
      {Icon && <Icon className="mt-0.5 size-5 shrink-0" aria-hidden="true" />}
      <div className="min-w-0">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={cx('text-pretty', title && 'mt-0.5 opacity-90')}>{children}</div>}
      </div>
    </div>
  )
}

/** Something to copy as it is: a key, a command, a challenge. */
export function CopyBox({ label, text, wrap = false, dark = false }: { label?: string; text: string; wrap?: boolean; dark?: boolean }) {
  const { t } = useI18n()
  const [done, setDone] = useState(false)
  useEffect(() => {
    if (!done) return
    const timer = window.setTimeout(() => setDone(false), 1600)
    return () => window.clearTimeout(timer)
  }, [done])
  return (
    <div className="min-w-0">
      {label && <p className="mb-1.5 text-sm font-medium text-ink-2">{label}</p>}
      <div className={cx('flex items-start gap-2 rounded-control border p-1.5 ps-3.5', dark ? 'border-white/10 bg-night text-paper' : 'border-ink/12 bg-paper-2')}>
        <code className={cx('min-w-0 flex-1 py-1.5 text-sm leading-relaxed', wrap ? 'break-all whitespace-pre-wrap' : 'overflow-x-auto whitespace-nowrap')}>{text}</code>
        <CopyButton text={text} done={done} onDone={() => setDone(true)} dark={dark} label={t(done ? 'action.copied' : 'action.copy')} />
      </div>
    </div>
  )
}
function CopyButton({ text, done, onDone, dark, label }: { text: string; done: boolean; onDone: () => void; dark: boolean; label: string }) {
  return (
    <button
      type="button"
      onClick={() => void navigator.clipboard?.writeText(text).then(onDone)}
      className={cx('inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-sm font-medium transition-colors', dark ? 'bg-white/10 hover:bg-white/20' : 'bg-white ring-1 ring-ink/10 hover:ring-ink/30')}
    >
      {done ? <Check className="size-3.5 text-forest-bright" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
      <span role="status">{label}</span>
    </button>
  )
}

/** A long identifier in a line of a table: cut where the line ends, whole in its title, copied by the sign beside it. */
export function Copyable({ text, className }: { text: string; className?: string }) {
  const { t } = useI18n()
  const [done, setDone] = useState(false)
  useEffect(() => {
    if (!done) return
    const timer = window.setTimeout(() => setDone(false), 1600)
    return () => window.clearTimeout(timer)
  }, [done])
  return (
    <span className={cx('flex min-w-0 items-center gap-1.5', className)}>
      <code className="min-w-0 truncate text-sm text-ink-2" title={text}>
        {text}
      </code>
      <button type="button" onClick={() => void navigator.clipboard?.writeText(text).then(() => setDone(true))} aria-label={`${t('action.copy')}: ${text}`} className="-my-1 shrink-0 rounded-md p-1.5 text-ink-3 transition-colors hover:bg-ink/[0.06] hover:text-ink">
        {done ? <Check className="size-4 text-forest" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
      </button>
      <span role="status" className="sr-only">
        {done ? t('action.copied') : ''}
      </span>
    </span>
  )
}

/**
 * A window over the page, for one decision. One shell for all of them: the
 * title, what the decision bears on, the content, and one line of actions at
 * its foot, the one that acts last. What cannot be undone says its consequence
 * in one sentence beside the button. It is the browser's own dialog: Escape
 * closes it, focus starts in its first field and stays inside; when it closes, focus goes back to what
 * opened it. On a phone it takes the whole screen.
 */
export function Dialog({ open, onClose, title, about, children, actions, consequence, onSubmit, wide }: { open: boolean; onClose: () => void; title: string; about?: ReactNode; children: ReactNode; actions?: ReactNode; consequence?: string; onSubmit?: (e: FormEvent) => void; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  const { t } = useI18n()
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) {
      const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
      dialog.showModal()
      // the browser gives the focus to the first thing that can take it, the sign that closes the window:
      // a person who came to answer starts in the first field instead
      dialog.querySelector<HTMLElement>('input:not([type=file]):not([type=hidden]), textarea, select')?.focus()
      return () => {
        if (dialog.open) dialog.close()
        // the page takes this window away while it is open: focus is handed back by hand
        if (opener?.isConnected) opener.focus()
      }
    }
    if (!open && dialog.open) dialog.close()
  }, [open])
  const frame = 'grid h-full max-h-[90svh] grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto] max-sm:max-h-none'
  const inside = (
    <>
      <header className="flex items-start justify-between gap-4 border-b border-paper-3 px-5 py-4 sm:px-6">
        <div className="min-w-0">
          <h2 className="font-sans text-lead font-semibold tracking-normal">{title}</h2>
          {about && <div className="mt-0.5 min-w-0 text-sm text-ink-3">{about}</div>}
        </div>
        <button type="button" onClick={onClose} aria-label={t('action.close')} className="-m-1.5 rounded-control p-1.5 text-ink-3 hover:bg-ink/[0.06] hover:text-ink">
          <X className="size-5" aria-hidden="true" />
        </button>
      </header>
      <div className="grid content-start gap-5 overflow-y-auto px-5 py-5 sm:px-6">{children}</div>
      {actions ? (
        <footer className="border-t border-paper-3 px-5 py-4 sm:px-6">
          {consequence && <p className="mb-4 text-sm text-pretty text-ink-2">{consequence}</p>}
          <div className="flex flex-wrap items-center justify-end gap-3">{actions}</div>
        </footer>
      ) : (
        <span />
      )}
    </>
  )
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      className="m-auto w-[min(100%-1.5rem,var(--w))] rounded-card border border-paper-3 bg-paper p-0 text-ink shadow-2xl backdrop:bg-night/55 open:animate-[rise_0.3s_var(--ease-settle)] max-sm:m-0 max-sm:h-dvh max-sm:max-h-none max-sm:w-screen max-sm:max-w-none max-sm:rounded-none max-sm:border-0"
      style={{ ['--w' as string]: wide ? '44rem' : '32rem' }}
    >
      {open &&
        (onSubmit ? (
          <form onSubmit={onSubmit} noValidate className={frame}>
            {inside}
          </form>
        ) : (
          <div className={frame}>{inside}</div>
        ))}
    </dialog>
  )
}

/** The head of a part of a page: its title, and a sentence under it. */
export function Heading({ title, text, center, light }: { title: string; text?: string; center?: boolean; light?: boolean }) {
  return (
    <div className={cx('max-w-3xl', center && 'mx-auto text-center')}>
      <h2 className={cx('text-heading', light && 'text-paper')}>{title}</h2>
      {text && <p className={cx('mt-3 text-lead', light ? 'text-paper/75' : 'text-ink-2')}>{text}</p>}
    </div>
  )
}

/** The mark of GitHub, where the code of the project is. It takes the colour and the size of the text around it. */
export function GitHubMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C2.422 18.07 1.633 17.7 1.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
    </svg>
  )
}
