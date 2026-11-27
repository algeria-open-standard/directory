import { useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ArrowRight, Check, CircleCheck, CircleX, LoaderCircle, MailCheck } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'

import { Rosette } from '@/design/motifs'
import { Notice, Button, Field, cx, ButtonLink, Input } from '@/design/ui'
import type { Key } from '@/i18n/en'
import { api, ApiError, type Identifier } from '@/lib/api'
import { useI18n } from '@/lib/i18n'
import { ME, useMe } from '@/lib/session'
import { LanguageSwitch, Brand } from '@/site/Shell'

/** What went wrong, in words, with what makes it right. An unknown code falls back to the general message. */
export function useErrorText() {
  const { t } = useI18n()
  return (err: unknown): string => {
    if (err instanceof ApiError) {
      const key = `error.${err.code}` as Key
      const text = t(key)
      if (text !== key) return text
      if (err.status === 429) return t('error.rate_limited')
    }
    return t('error.server')
  }
}

/** The frame of every account screen: the form in the middle, the way back to the site above it. */
export function AuthFrame({ title, lead, children, wide }: { title: string; lead?: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className="grid min-h-svh lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
      <aside className="relative hidden overflow-hidden bg-forest-deep text-paper lg:block">
        <Rosette className="pointer-events-none absolute -start-44 top-1/2 -translate-y-1/2 text-brass-light opacity-35" size={760} />
        <div className="relative flex h-full flex-col justify-between p-12">
          <Brand light />
          <SidePanel />
        </div>
      </aside>
      <div className="flex min-h-svh flex-col">
        <header className="flex items-center justify-between gap-4 px-6 py-5 sm:px-10">
          <span className="lg:hidden">
            <Brand />
          </span>
          <Link to="/" viewTransition className="link hidden items-center gap-1.5 text-sm text-ink-2 lg:inline-flex">
            <ArrowLeft className="size-4 rtl:-scale-x-100" aria-hidden="true" />
            <BackText />
          </Link>
          <LanguageSwitch />
        </header>
        <main className="flex flex-1 items-center justify-center px-6 pb-16 sm:px-10">
          <div className={cx('w-full', wide ? 'max-w-xl' : 'max-w-md')}>
            <h1 className="text-4xl">{title}</h1>
            {lead && <p className="mt-3 text-ink-2">{lead}</p>}
            <div className="mt-8">{children}</div>
          </div>
        </main>
      </div>
    </div>
  )
}
function BackText() {
  const { t } = useI18n()
  return <>{t('auth.back')}</>
}
function SidePanel() {
  const { t } = useI18n()
  return (
    <div>
      <p className="font-display text-4xl leading-tight">{t('auth.panel')}</p>
      <ul className="mt-8 grid gap-3 text-paper/80">
        {(['auth.panel.1', 'auth.panel.2', 'auth.panel.3'] as Key[]).map((k) => (
          <li key={k} className="flex gap-3">
            <Check className="mt-1 size-5 shrink-0 text-brass-light" aria-hidden="true" />
            {t(k)}
          </li>
        ))}
      </ul>
    </div>
  )
}

// ---- sign in ------------------------------------------------------------------------------

export function SignIn() {
  const { t } = useI18n()
  const errorText = useErrorText()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const { data: me } = useMe()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [needCode, setNeedCode] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<{ text: string; unconfirmed?: boolean } | null>(null)
  const [resent, setResent] = useState(false)
  const codeRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (needCode) codeRef.current?.focus()
  }, [needCode])
  if (me) return <Navigate to="/account" replace />

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const session = await api.signIn(email.trim(), password, needCode ? code.trim() : undefined)
      qc.setQueryData(ME, session)
      void navigate('/account', { viewTransition: true })
    } catch (err) {
      if (err instanceof ApiError && err.code === 'totp_required') setNeedCode(true)
      else setError({ text: errorText(err), unconfirmed: err instanceof ApiError && err.code === 'email_unconfirmed' })
    } finally {
      setBusy(false)
    }
  }
  return (
    <AuthFrame title={t('signin.title')} lead={t('signin.lead')}>
      <form onSubmit={submit} noValidate className="grid gap-5">
        {error && (
          <Notice tone="alert" icon={CircleX}>
            {error.text}
            {error.unconfirmed && (
              <button type="button" className="link mt-1 block font-medium" onClick={() => void api.resend(email.trim()).then(() => setResent(true))}>
                {t(resent ? 'signin.resent' : 'signin.resend')}
              </button>
            )}
          </Notice>
        )}
        {!needCode ? (
          <>
            <Field label={t('field.email')}>{(f) => <Input {...f} type="email" name="email" autoComplete="username" autoFocus required value={email} onChange={(e) => setEmail(e.target.value)} dir="ltr" />}</Field>
            <Field label={t('field.password')}>{(f) => <Input {...f} type="password" name="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} dir="ltr" />}</Field>
          </>
        ) : (
          <Field label={t('field.code')} hint={t('field.code.hint')}>
            {(f) => <Input {...f} ref={codeRef} name="code" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} dir="ltr" className="mono tracking-[0.3em]" />}
          </Field>
        )}
        <Button type="submit" size="large" busy={busy}>
          {t(needCode ? 'signin.confirm' : 'signin.submit')}
        </Button>
        {needCode ? (
          <button type="button" className="link justify-self-start text-sm text-ink-2" onClick={() => (setNeedCode(false), setCode(''))}>
            {t('action.back')}
          </button>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
            <Link to="/password" className="link text-ink-2" viewTransition>
              {t('signin.forgot')}
            </Link>
            <span className="text-ink-3">
              {t('signin.none')}{' '}
              <Link to="/sign-up" className="link font-medium text-forest" viewTransition>
                {t('nav.signup')}
              </Link>
            </span>
          </div>
        )}
      </form>
    </AuthFrame>
  )
}

// ---- sign up ------------------------------------------------------------------------------

type Errors = Partial<Record<string, string>>

export function SignUp() {
  const { t, lang } = useI18n()
  const errorText = useErrorText()
  const { data: me } = useMe()
  const [step, setStep] = useState(0)
  const [org, setOrg] = useState({ name: '', legalForm: '', wilaya: '', address: '', website: '', nif: '', rc: '' })
  const [person, setPerson] = useState({ fullName: '', role: '', email: '', phone: '' })
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [errors, setErrors] = useState<Errors>({})
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const [sent, setSent] = useState(false)
  if (me) return <Navigate to="/account" replace />

  const steps: Key[] = ['signup.step.org', 'signup.step.person', 'signup.step.password']
  const check = (which: number): Errors => {
    const e: Errors = {}
    if (which === 0) {
      if (!org.name.trim()) e['organisation.name'] = t('error.required')
      if (!org.nif.trim() && !org.rc.trim()) e['organisation.identifiers'] = t('signup.identifier.required')
      if (org.wilaya && !/^\d{2}$/.test(org.wilaya)) e['organisation.wilaya'] = t('signup.wilaya.bad')
    }
    if (which === 1) {
      if (!person.fullName.trim()) e['person.fullName'] = t('error.required')
      if (!/^\S+@\S+\.\S+$/.test(person.email.trim())) e['person.email'] = t('error.email')
    }
    if (which === 2) {
      if (password.length < 10) e.password = t('error.password')
      else if (password !== again) e.again = t('error.again')
    }
    return e
  }
  async function next(e: FormEvent) {
    e.preventDefault()
    const found = check(step)
    setErrors(found)
    if (Object.keys(found).length) return
    if (step < 2) return setStep(step + 1)
    setBusy(true)
    setFailure('')
    const identifiers: Identifier[] = [
      ...(org.nif.trim() ? [{ scheme: 'dz:nif', value: org.nif.replace(/\s+/g, '') }] : []),
      ...(org.rc.trim() ? [{ scheme: 'dz:rc', value: org.rc.replace(/\s+/g, '') }] : []),
    ]
    try {
      await api.signUp({
        organisation: { name: org.name.trim(), legalForm: org.legalForm.trim(), wilaya: org.wilaya, address: org.address.trim(), website: org.website.trim(), identifiers },
        person: { fullName: person.fullName.trim(), role: person.role.trim(), email: person.email.trim(), phone: person.phone.trim() },
        password,
        lang,
      })
      setSent(true)
    } catch (err) {
      // the server names the field: go back to the step that holds it
      if (err instanceof ApiError && (err.code === 'email_taken' || err.field?.startsWith('person'))) {
        setStep(1)
        setErrors({ [err.field ?? 'person.email']: errorText(err) })
      } else if (err instanceof ApiError && (err.code === 'identifier_taken' || err.field?.startsWith('organisation'))) {
        setStep(0)
        setErrors({ [err.field ?? 'organisation.identifiers']: errorText(err) })
      } else setFailure(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  if (sent) {
    return (
      <AuthFrame title={t('signup.sent')} lead={t('signup.sent.text', { email: person.email.trim() })}>
        <Notice tone="ok" icon={MailCheck}>
          {t('signup.sent.next')}
        </Notice>
        <ButtonLink to="/sign-in" variant="outline" className="mt-6">
          {t('nav.signin')}
        </ButtonLink>
      </AuthFrame>
    )
  }
  return (
    <AuthFrame title={t('signup.title')} lead={t('signup.lead')} wide>
      <ol className="mb-8 flex items-center gap-3" aria-label={t('signup.steps')}>
        {steps.map((label, i) => (
          <li key={label} className="flex flex-1 items-center gap-3" aria-current={i === step ? 'step' : undefined}>
            <span className={cx('grid size-8 shrink-0 place-items-center rounded-full text-sm font-semibold transition-colors', i < step ? 'bg-forest text-paper' : i === step ? 'bg-ink text-paper' : 'bg-paper-3 text-ink-3')}>
              {i < step ? <Check className="size-4" aria-hidden="true" /> : i + 1}
            </span>
            <span className={cx('hidden text-sm sm:block', i === step ? 'font-semibold' : 'text-ink-3')}>{t(label)}</span>
            {i < steps.length - 1 && <span className={cx('h-px flex-1', i < step ? 'bg-forest' : 'bg-paper-3')} aria-hidden="true" />}
          </li>
        ))}
      </ol>
      <form onSubmit={next} noValidate className="grid gap-5" key={step}>
        {failure && (
          <Notice tone="alert" icon={CircleX}>
            {failure}
          </Notice>
        )}
        {step === 0 && (
          <div className="rise grid gap-5">
            <Field label={t('org.name')} error={errors['organisation.name']}>
              {(f) => <Input {...f} autoFocus name="organization" autoComplete="organization" value={org.name} onChange={(e) => setOrg({ ...org, name: e.target.value })} />}
            </Field>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label={t('org.legalForm')} optional>
                {(f) => <Input {...f} list="legal-forms" value={org.legalForm} onChange={(e) => setOrg({ ...org, legalForm: e.target.value })} placeholder="SARL" />}
              </Field>
              <Field label={t('org.wilaya')} hint={t('org.wilaya.hint')} error={errors['organisation.wilaya']} optional>
                {(f) => <Input {...f} inputMode="numeric" maxLength={2} value={org.wilaya} onChange={(e) => setOrg({ ...org, wilaya: e.target.value.trim() })} dir="ltr" placeholder="16" />}
              </Field>
            </div>
            <datalist id="legal-forms">
              {['SARL', 'EURL', 'SPA', 'SNC', 'Entreprise individuelle', 'Coopérative', 'Association'].map((x) => (
                <option key={x} value={x} />
              ))}
            </datalist>
            <fieldset className="grid gap-5 sm:grid-cols-2">
              <legend className="sr-only">{t('org.identifiers')}</legend>
              <Field label={t('id.dz:nif')} error={errors['organisation.identifiers']}>
                {(f) => <Input {...f} inputMode="numeric" value={org.nif} onChange={(e) => setOrg({ ...org, nif: e.target.value })} dir="ltr" className="mono" />}
              </Field>
              <Field label={t('id.dz:rc')}>{(f) => <Input {...f} value={org.rc} onChange={(e) => setOrg({ ...org, rc: e.target.value })} dir="ltr" className="mono" />}</Field>
            </fieldset>
            <Field label={t('org.address')} optional>
              {(f) => <Input {...f} autoComplete="street-address" value={org.address} onChange={(e) => setOrg({ ...org, address: e.target.value })} />}
            </Field>
          </div>
        )}
        {step === 1 && (
          <div className="rise grid gap-5">
            <Field label={t('person.fullName')} error={errors['person.fullName']}>
              {(f) => <Input {...f} autoFocus autoComplete="name" value={person.fullName} onChange={(e) => setPerson({ ...person, fullName: e.target.value })} />}
            </Field>
            <Field label={t('person.role')} hint={t('person.role.hint')} optional>
              {(f) => <Input {...f} autoComplete="organization-title" value={person.role} onChange={(e) => setPerson({ ...person, role: e.target.value })} />}
            </Field>
            <Field label={t('field.email')} hint={t('person.email.hint')} error={errors['person.email']}>
              {(f) => <Input {...f} type="email" autoComplete="email" value={person.email} onChange={(e) => setPerson({ ...person, email: e.target.value })} dir="ltr" />}
            </Field>
            <Field label={t('person.phone')} optional>
              {(f) => <Input {...f} type="tel" autoComplete="tel" value={person.phone} onChange={(e) => setPerson({ ...person, phone: e.target.value })} dir="ltr" />}
            </Field>
          </div>
        )}
        {step === 2 && (
          <div className="rise grid gap-5">
            <Field label={t('field.password')} hint={t('field.password.hint')} error={errors.password}>
              {(f) => <Input {...f} autoFocus type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} dir="ltr" />}
            </Field>
            <Field label={t('field.again')} error={errors.again}>
              {(f) => <Input {...f} type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} dir="ltr" />}
            </Field>
            <p className="text-sm text-ink-3">{t('signup.terms')}</p>
          </div>
        )}
        <div className="mt-2 flex items-center justify-between gap-3">
          {step > 0 ? (
            <Button variant="quiet" onClick={() => (setErrors({}), setStep(step - 1))}>
              <ArrowLeft className="rtl:-scale-x-100" aria-hidden="true" />
              {t('action.back')}
            </Button>
          ) : (
            <span className="text-sm text-ink-3">
              {t('signup.already')}{' '}
              <Link to="/sign-in" className="link font-medium text-forest" viewTransition>
                {t('nav.signin')}
              </Link>
            </span>
          )}
          <Button type="submit" size="large" busy={busy}>
            {t(step < 2 ? 'action.continue' : 'signup.submit')}
            {step < 2 && <ArrowRight className="rtl:-scale-x-100" aria-hidden="true" />}
          </Button>
        </div>
      </form>
    </AuthFrame>
  )
}

// ---- confirming the address --------------------------------------------------------------

export function Confirm() {
  const { t } = useI18n()
  const errorText = useErrorText()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const token = params.get('token') ?? ''
  const [error, setError] = useState('')
  const asked = useRef(false)
  useEffect(() => {
    // a link is good once: it is presented once, whatever the page does afterwards
    if (asked.current || !token) return
    asked.current = true
    api
      .confirm(token)
      .then((session) => {
        qc.setQueryData(ME, session)
        void navigate('/account', { replace: true, viewTransition: true })
      })
      .catch((err: unknown) => setError(errorText(err)))
  }, [token, qc, navigate, errorText])
  return (
    <AuthFrame title={t('confirm.title')}>
      {!token || error ? (
        <>
          <Notice tone="alert" icon={CircleX} title={error || t('error.token_invalid')}>
            {t('confirm.fix')}
          </Notice>
          <ButtonLink to="/sign-in" variant="outline" className="mt-6">
            {t('nav.signin')}
          </ButtonLink>
        </>
      ) : (
        <p className="flex items-center gap-3 text-ink-2">
          <LoaderCircle className="size-5 animate-spin text-forest" aria-hidden="true" />
          {t('confirm.wait')}
        </p>
      )}
    </AuthFrame>
  )
}

// ---- a forgotten password ----------------------------------------------------------------

export function Password() {
  const { t } = useI18n()
  const errorText = useErrorText()
  const [params] = useSearchParams()
  const token = params.get('token')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState('')

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError('')
    if (token) {
      if (password.length < 10) return setError(t('error.password'))
      if (password !== again) return setError(t('error.again'))
    } else if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError(t('error.email'))
    setBusy(true)
    try {
      await (token ? api.reset(token, password) : api.forgot(email.trim()))
      setDone(true)
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }
  if (done) {
    return (
      <AuthFrame title={t(token ? 'reset.done' : 'forgot.sent')}>
        <Notice tone="ok" icon={token ? CircleCheck : MailCheck}>
          {t(token ? 'reset.done.text' : 'forgot.sent.text')}
        </Notice>
        <ButtonLink to="/sign-in" className="mt-6">
          {t('nav.signin')}
        </ButtonLink>
      </AuthFrame>
    )
  }
  return (
    <AuthFrame title={t(token ? 'reset.title' : 'forgot.title')} lead={t(token ? 'reset.lead' : 'forgot.lead')}>
      <form onSubmit={submit} noValidate className="grid gap-5">
        {error && (
          <Notice tone="alert" icon={CircleX}>
            {error}
          </Notice>
        )}
        {token ? (
          <>
            <Field label={t('field.password.new')} hint={t('field.password.hint')}>
              {(f) => <Input {...f} autoFocus type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} dir="ltr" />}
            </Field>
            <Field label={t('field.again')}>{(f) => <Input {...f} type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} dir="ltr" />}</Field>
          </>
        ) : (
          <Field label={t('field.email')}>{(f) => <Input {...f} autoFocus type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} dir="ltr" />}</Field>
        )}
        <Button type="submit" size="large" busy={busy}>
          {t(token ? 'reset.submit' : 'forgot.submit')}
        </Button>
        <Link to="/sign-in" className="link justify-self-start text-sm text-ink-2" viewTransition>
          {t('action.back')}
        </Link>
      </form>
    </AuthFrame>
  )
}
