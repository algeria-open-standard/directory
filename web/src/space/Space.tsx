import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, Check, CircleCheck, CircleDashed, CircleX, Clock, FileText, LoaderCircle, LogOut, Trash2, Upload } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Navigate, NavLink, Outlet, useNavigate } from 'react-router-dom'

import { useErrorText } from '@/auth/Auth'
import { Rule } from '@/design/motifs'
import { Notice, Button, Field, Select, cx, Status, ButtonLink, Input, type Tone } from '@/design/ui'
import type { Key } from '@/i18n/en'
import { api, ApiError, type Doc, type Organisation, type OrgStatus, type Steps } from '@/lib/api'
import { useDates, useI18n } from '@/lib/i18n'
import { useMe, useSignOut } from '@/lib/session'
import { LanguageSwitch, Brand } from '@/site/Shell'

// The space of an organisation: where it stands on the way to a published key,
// its profile and supporting documents, its keys, and the security of its account.

export const ORG = ['organisation'] as const

export const STATUS: Record<OrgStatus, [Tone, typeof CircleCheck, Key]> = {
  unconfirmed: ['pending', CircleDashed, 'status.unconfirmed'],
  incomplete: ['pending', CircleDashed, 'status.incomplete'],
  in_review: ['pending', Clock, 'status.in_review'],
  validated: ['ok', CircleCheck, 'status.validated'],
  refused: ['alert', CircleX, 'status.refused'],
  closed: ['neutral', CircleX, 'status.closed'],
}

export function useOrganisation() {
  return useQuery({ queryKey: ORG, queryFn: api.organisation })
}

/** A page of the space: its title, what it is for, and its content in one column. */
export function Page({ title, lead, action, children }: { title: string; lead?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <div className="wrap max-w-4xl py-10 lg:py-14">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-[clamp(1.9rem,4vw,2.75rem)]">{title}</h1>
          {lead && <p className="mt-2 max-w-2xl text-ink-2">{lead}</p>}
        </div>
        {action}
      </header>
      <div className="mt-8 grid gap-6">{children}</div>
    </div>
  )
}

export default function SpaceLayout() {
  const { t } = useI18n()
  const { data: me, isLoading } = useMe()
  const signOut = useSignOut()
  const navigate = useNavigate()
  if (isLoading) return <div className="grid min-h-svh place-items-center"><LoaderCircle className="size-7 animate-spin text-forest" aria-hidden="true" /></div>
  if (!me) return <Navigate to="/sign-in" replace />
  const tab = ({ isActive }: { isActive: boolean }) => cx('relative px-1 py-4 text-[0.95rem] font-medium whitespace-nowrap transition-colors', isActive ? 'text-forest after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-forest' : 'text-ink-2 hover:text-ink')
  return (
    <div className="flex min-h-svh flex-col">
      <header className="border-b border-paper-3 bg-white">
        <div className="wrap flex h-18 items-center justify-between gap-4">
          <Brand compact />
          <div className="flex items-center gap-3">
            <span className="hidden min-w-0 text-end sm:block">
              <span className="block truncate text-sm font-semibold" dir="auto">
                {me.organisation.name}
              </span>
              <span className="block truncate text-xs text-ink-3" dir="ltr">
                {me.user.email}
              </span>
            </span>
            <LanguageSwitch />
            <Button
              variant="quiet"
              size="small"
              onClick={() =>
                void signOut().then(() => navigate('/', { viewTransition: true }))
              }
            >
              <LogOut aria-hidden="true" />
              <span className="hidden sm:inline">{t('action.signout')}</span>
            </Button>
          </div>
        </div>
        <nav aria-label={t('space.nav')} className="wrap flex gap-7 overflow-x-auto">
          <NavLink to="/account" end className={tab} viewTransition>
            {t('space.overview')}
          </NavLink>
          <NavLink to="/account/organisation" className={tab} viewTransition>
            {t('space.organisation')}
          </NavLink>
          <NavLink to="/account/keys" className={tab} viewTransition>
            {t('space.keys')}
          </NavLink>
          <NavLink to="/account/security" className={tab} viewTransition>
            {t('space.security')}
          </NavLink>
        </nav>
      </header>
      <main className="flex-1 bg-paper">
        <Outlet />
      </main>
      <Rule className="wrap pb-8" />
    </div>
  )
}

// ---- where the organisation stands --------------------------------------------------------

function Step({ n, done, current, title, text, children, last }: { n: number; done: boolean; current: boolean; title: string; text: string; children?: ReactNode; last?: boolean }) {
  return (
    <li className="relative grid grid-cols-[2.5rem_minmax(0,1fr)] gap-x-4" aria-current={current ? 'step' : undefined}>
      {!last && <span className={cx('absolute start-5 top-10 bottom-0 w-px', done ? 'bg-forest' : 'bg-paper-3')} aria-hidden="true" />}
      <span className={cx('relative z-10 grid size-10 place-items-center rounded-full font-display text-base font-semibold', done ? 'bg-forest text-paper' : current ? 'bg-ink text-paper' : 'bg-paper-3 text-ink-3')}>
        {done ? <Check className="size-5" aria-hidden="true" /> : n}
      </span>
      <div className={cx('min-w-0', !last && 'pb-8')}>
        <h2 className={cx('pt-1.5 font-sans text-lg font-semibold tracking-normal', !done && !current && 'text-ink-3')}>{title}</h2>
        {(current || done) && <p className="mt-1 max-w-xl text-ink-2">{text}</p>}
        {current && children && <div className="mt-4 flex flex-wrap items-center gap-3">{children}</div>}
      </div>
    </li>
  )
}

export function Overview() {
  const { t } = useI18n()
  const dates = useDates()
  const errorText = useErrorText()
  const qc = useQueryClient()
  const { data } = useOrganisation()
  const submit = useMutation({ mutationFn: api.submit, onSuccess: () => qc.invalidateQueries({ queryKey: ORG }) })
  if (!data) return <Page title={t('space.overview')}>{null}</Page>
  const { organisation: org, steps } = data
  const [tone, icon, label] = STATUS[org.status]
  const ready = steps.profileComplete && steps.documentsProvided
  const refused = org.status === 'refused'
  // the first step that is not done is the one to act on
  const order: (keyof Steps)[] = ['emailConfirmed', 'profileComplete', 'documentsProvided', 'submitted', 'validated', 'totpEnabled', 'hasActiveKey']
  const at = refused ? 'submitted' : (order.find((k) => !steps[k]) ?? null)
  const is = (...keys: (keyof Steps)[]) => at !== null && keys.includes(at)
  return (
    <Page title={org.name} lead={t('space.overview.lead')} action={<Status tone={tone} icon={icon} className="!text-base">{t(label)}</Status>}>
      {refused && (
        <Notice tone="alert" icon={CircleX} title={t('space.refused')}>
          {org.reviewNote}
          <span className="mt-1 block">{t('space.refused.fix')}</span>
        </Notice>
      )}
      {org.status === 'closed' && (
        <Notice tone="neutral" icon={CircleX} title={t('status.closed')}>
          {t('space.closed', { date: dates.day(org.closedOn) })}
        </Notice>
      )}
      <ol className="card p-6 sm:p-8">
        <Step n={1} done={steps.emailConfirmed} current={is('emailConfirmed')} title={t('step.email')} text={t('step.email.text')} />
        <Step n={2} done={ready && !refused} current={is('profileComplete', 'documentsProvided') || (refused && !ready)} title={t('step.profile')} text={t(ready ? 'step.profile.done' : 'step.profile.text')}>
          <ButtonLink to="/account/organisation">
            {t('step.profile.go')}
            <ArrowRight className="rtl:-scale-x-100" aria-hidden="true" />
          </ButtonLink>
        </Step>
        <Step n={3} done={steps.submitted && !refused} current={(is('submitted') && ready) || (refused && ready)} title={t('step.submit')} text={t(steps.submitted && !refused ? 'step.submit.done' : 'step.submit.text', { date: dates.day(org.submittedAt) })}>
          <Button busy={submit.isPending} onClick={() => submit.mutate()}>
            {t(refused ? 'step.submit.again' : 'step.submit.go')}
          </Button>
          {submit.isError && <p className="text-sm text-wax-deep">{errorText(submit.error)}</p>}
        </Step>
        <Step n={4} done={steps.validated} current={org.status === 'in_review'} title={t('step.validation')} text={t(steps.validated ? 'step.validation.done' : 'step.validation.text', { date: dates.day(org.validatedAt), degree: org.verification ? t(`verification.${org.verification}` as Key) : '' })} />
        <Step n={5} done={steps.totpEnabled} current={steps.validated && !steps.totpEnabled} title={t('step.totp')} text={t(steps.totpEnabled ? 'step.totp.done' : 'step.totp.text')}>
          <ButtonLink to="/account/security">
            {t('step.totp.go')}
            <ArrowRight className="rtl:-scale-x-100" aria-hidden="true" />
          </ButtonLink>
        </Step>
        <Step n={6} done={steps.hasActiveKey} current={steps.validated && steps.totpEnabled && !steps.hasActiveKey} title={t('step.key')} text={t(steps.hasActiveKey ? 'step.key.done' : 'step.key.text')} last>
          <ButtonLink to="/account/keys">
            {t('step.key.go')}
            <ArrowRight className="rtl:-scale-x-100" aria-hidden="true" />
          </ButtonLink>
        </Step>
      </ol>
      {steps.hasActiveKey && (
        <Notice tone="ok" icon={CircleCheck} title={t('space.published')}>
          {t('space.published.text')}{' '}
          <a href={`/directory/${org.id}`} className="link font-medium">
            {t('space.published.see')}
          </a>
        </Notice>
      )}
    </Page>
  )
}

// ---- the profile and the supporting documents ----------------------------------------------

const KINDS: Doc['kind'][] = ['rc', 'nif', 'nis', 'statutes', 'mandate', 'other']
const size = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} Ko` : `${(n / 1024 / 1024).toFixed(1)} Mo`)

function Documents({ documents, editable }: { documents: Doc[]; editable: boolean }) {
  const { t } = useI18n()
  const dates = useDates()
  const errorText = useErrorText()
  const qc = useQueryClient()
  const input = useRef<HTMLInputElement>(null)
  const [kind, setKind] = useState<Doc['kind']>('rc')
  const [error, setError] = useState('')
  const add = useMutation({
    mutationFn: (file: File) => api.addDocument(kind, file),
    onSuccess: () => qc.invalidateQueries({ queryKey: ORG }),
    onError: (err) => setError(err instanceof ApiError && err.code === 'too_large' ? t('doc.tooLarge') : err instanceof ApiError && err.field === 'file' ? t('doc.badType') : errorText(err)),
    onSettled: () => {
      if (input.current) input.current.value = ''
    },
  })
  const remove = useMutation({ mutationFn: api.removeDocument, onSuccess: () => qc.invalidateQueries({ queryKey: ORG }) })
  return (
    <section className="card p-6 sm:p-8">
      <h2 className="text-2xl">{t('doc.title')}</h2>
      <p className="mt-2 max-w-2xl text-ink-2">{t('doc.text')}</p>
      {documents.length > 0 && (
        <ul className="mt-5 divide-y divide-paper-3 rounded-2xl border border-paper-3">
          {documents.map((d) => (
            <li key={d.id} className="flex items-center gap-4 px-4 py-3">
              <FileText className="size-5 shrink-0 text-forest" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <a href={`/api/organisation/documents/${d.id}/file`} target="_blank" rel="noreferrer" className="link block truncate font-medium" dir="auto">
                  {d.filename}
                </a>
                <span className="block text-sm text-ink-3">
                  {t(`doc.kind.${d.kind}` as Key)}, {size(d.size)}, {dates.day(d.uploadedAt)}
                </span>
              </span>
              {editable && (
                <button type="button" onClick={() => remove.mutate(d.id)} aria-label={t('doc.remove', { name: d.filename })} className="rounded-full p-2 text-ink-3 transition-colors hover:bg-wax-pale hover:text-wax-deep">
                  <Trash2 className="size-4.5" aria-hidden="true" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {editable ? (
        <div className="mt-5 flex flex-wrap items-end gap-3">
          <div className="min-w-48 flex-1">
            <Field label={t('doc.kind')}>
              {(f) => (
                <Select {...f} value={kind} onChange={(e) => setKind(e.target.value as Doc['kind'])}>
                  {KINDS.map((k) => (
                    <option key={k} value={k}>
                      {t(`doc.kind.${k}` as Key)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>
          <input ref={input} type="file" accept="application/pdf,image/png,image/jpeg" className="sr-only" aria-label={t('doc.add')} onChange={(e) => (setError(''), e.target.files?.[0] && add.mutate(e.target.files[0]))} />
          <Button variant="outline" busy={add.isPending} onClick={() => input.current?.click()}>
            <Upload aria-hidden="true" />
            {t('doc.add')}
          </Button>
        </div>
      ) : (
        documents.length === 0 && <p className="mt-4 text-ink-3">{t('doc.none')}</p>
      )}
      <p className="mt-3 text-sm text-ink-3">{t('doc.hint')}</p>
      {error && (
        <p role="alert" className="mt-2 text-sm text-wax-deep">
          {error}
        </p>
      )}
    </section>
  )
}

function ProfileForm({ org, editable }: { org: Organisation; editable: boolean }) {
  const { t } = useI18n()
  const errorText = useErrorText()
  const qc = useQueryClient()
  const value = (scheme: string) => org.identifiers.find((i) => i.scheme === scheme)?.value ?? ''
  const [form, setForm] = useState({ name: org.name, legalForm: org.legalForm, wilaya: org.wilaya, address: org.address, website: org.website, nif: value('dz:nif'), nis: value('dz:nis'), rc: value('dz:rc'), cnas: value('dz:cnas-employer') })
  const [saved, setSaved] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const save = useMutation({
    mutationFn: () =>
      api.saveOrganisation({
        name: form.name.trim(),
        legalForm: form.legalForm.trim(),
        wilaya: form.wilaya.trim(),
        address: form.address.trim(),
        website: form.website.trim(),
        identifiers: (
          [
            ['dz:nif', form.nif],
            ['dz:nis', form.nis],
            ['dz:rc', form.rc],
            ['dz:cnas-employer', form.cnas],
          ] as const
        )
          .filter(([, v]) => v.trim())
          .map(([scheme, v]) => ({ scheme, value: v.replace(/\s+/g, '') })),
      }),
    onSuccess: () => {
      setSaved(true)
      void qc.invalidateQueries({ queryKey: ORG })
      void qc.invalidateQueries({ queryKey: ['me'] })
    },
    onError: (err) => setErrors({ [err instanceof ApiError && err.field ? err.field : 'form']: errorText(err) }),
  })
  useEffect(() => {
    if (!saved) return
    const timer = window.setTimeout(() => setSaved(false), 2400)
    return () => window.clearTimeout(timer)
  }, [saved])
  const submit = (e: FormEvent) => {
    e.preventDefault()
    setErrors({})
    if (!form.name.trim()) return setErrors({ name: t('error.required') })
    if (!form.nif.trim() && !form.rc.trim()) return setErrors({ identifiers: t('signup.identifier.required') })
    if (form.wilaya && !/^\d{2}$/.test(form.wilaya)) return setErrors({ wilaya: t('signup.wilaya.bad') })
    save.mutate()
  }
  const text = (key: keyof typeof form) => ({ value: form[key], disabled: !editable, onChange: (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value }) })
  return (
    <form onSubmit={submit} noValidate className="card grid gap-5 p-6 sm:p-8">
      <h2 className="text-2xl">{t('org.profile')}</h2>
      {errors.form && (
        <Notice tone="alert" icon={CircleX}>
          {errors.form}
        </Notice>
      )}
      <Field label={t('org.name')} error={errors.name}>
        {(f) => <Input {...f} {...text('name')} />}
      </Field>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label={t('org.legalForm')} optional>
          {(f) => <Input {...f} {...text('legalForm')} />}
        </Field>
        <Field label={t('org.wilaya')} hint={t('org.wilaya.hint')} error={errors.wilaya} optional>
          {(f) => <Input {...f} {...text('wilaya')} inputMode="numeric" maxLength={2} dir="ltr" />}
        </Field>
        <Field label={t('id.dz:nif')} error={errors.identifiers ?? errors['identifiers']}>
          {(f) => <Input {...f} {...text('nif')} dir="ltr" className="mono" />}
        </Field>
        <Field label={t('id.dz:rc')}>{(f) => <Input {...f} {...text('rc')} dir="ltr" className="mono" />}</Field>
        <Field label={t('id.dz:nis')} optional>
          {(f) => <Input {...f} {...text('nis')} dir="ltr" className="mono" />}
        </Field>
        <Field label={t('id.dz:cnas-employer')} optional>
          {(f) => <Input {...f} {...text('cnas')} dir="ltr" className="mono" />}
        </Field>
      </div>
      <Field label={t('org.address')} optional>
        {(f) => <Input {...f} {...text('address')} />}
      </Field>
      <Field label={t('org.website')} hint={t('org.website.hint')} optional>
        {(f) => <Input {...f} {...text('website')} dir="ltr" placeholder="exemple.dz" />}
      </Field>
      {editable && (
        <div className="flex items-center gap-4">
          <Button type="submit" busy={save.isPending}>
            {t('action.save')}
          </Button>
          {saved && (
            <Status tone="ok" icon={Check}>
              {t('action.saved')}
            </Status>
          )}
        </div>
      )}
    </form>
  )
}

export function OrganisationPage() {
  const { t } = useI18n()
  const { data } = useOrganisation()
  if (!data) return <Page title={t('space.organisation')}>{null}</Page>
  const { organisation: org, documents } = data
  const editable = org.status === 'incomplete' || org.status === 'refused'
  return (
    <Page title={t('space.organisation')} lead={t('space.organisation.lead')}>
      {!editable && (
        <Notice tone="neutral" icon={org.status === 'in_review' ? Clock : CircleCheck}>
          {t(org.status === 'in_review' ? 'org.locked.review' : 'org.locked')}
        </Notice>
      )}
      <ProfileForm key={org.id} org={org} editable={editable} />
      <Documents documents={documents} editable={editable} />
    </Page>
  )
}
