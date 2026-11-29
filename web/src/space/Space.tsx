import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, ArrowUpRight, Check, CircleCheck, CircleDashed, CircleX, Clock, LoaderCircle, Trash2, Upload } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Navigate, Outlet, useNavigate } from 'react-router-dom'

import { useErrorText } from '@/auth/Auth'
import { Notice, Button, Field, Select, cx, Status, ButtonLink, Input, type Tone } from '@/design/ui'
import { Empty, Facts, LINE, Page, Ruled, Section, WorkShell } from '@/design/work'
import type { Key } from '@/i18n/en'
import { api, ApiError, type Doc, type Organisation, type OrgStatus, type Steps } from '@/lib/api'
import { useDates, useI18n } from '@/lib/i18n'
import { useMe, useSignOut } from '@/lib/session'
import { useIdentifierName } from '@/site/Directory'

// The account of a company: where it stands on the way to a published key,
// its file and supporting documents, its keys, and the security of its account.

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

/** The state of the account of a company, as every page of the account shows it under its title. */
export function OrgState({ status }: { status: OrgStatus }) {
  const { t } = useI18n()
  const [tone, icon, label] = STATUS[status]
  return (
    <Status tone={tone} icon={icon}>
      {t(label)}
    </Status>
  )
}

export default function SpaceLayout() {
  const { t } = useI18n()
  const { data: me, isLoading } = useMe()
  const signOut = useSignOut()
  const navigate = useNavigate()
  if (isLoading) return <div className="grid min-h-svh place-items-center"><LoaderCircle className="size-7 animate-spin text-forest" aria-hidden="true" /></div>
  if (!me) return <Navigate to="/sign-in" replace />
  return (
    <WorkShell
      nav={t('space.nav')}
      tabs={[
        { to: '/account', end: true, text: t('space.overview') },
        { to: '/account/organisation', text: t('space.organisation') },
        { to: '/account/keys', text: t('space.keys') },
        { to: '/account/security', text: t('space.security') },
      ]}
      who={me.organisation.name}
      mail={me.user.email}
      onSignOut={() => void signOut().then(() => navigate('/', { viewTransition: true }))}
    >
      <Outlet />
    </WorkShell>
  )
}

// ---- where the company stands -------------------------------------------------------------

/** A step of the way to a published key: one line, except the one to act on, which says what to do and offers it. */
function Step({ n, done, current, title, text, note, children }: { n: number; done: boolean; current: boolean; title: string; text: string; note?: string; children?: ReactNode }) {
  return (
    <li className={cx(LINE, 'grid grid-cols-[1.75rem_minmax(0,1fr)] gap-x-3', current ? 'py-5' : 'py-3')} aria-current={current ? 'step' : undefined}>
      <span className={cx('mono text-sm leading-6', done ? 'text-forest' : current ? 'font-medium text-ink' : 'text-ink-3')}>{done ? <Check className="mt-0.5 size-5" aria-hidden="true" /> : n}</span>
      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-0.5">
          <h3 className={cx('font-sans text-base tracking-normal', current ? 'font-semibold' : 'font-medium', !done && !current && 'text-ink-3')}>{title}</h3>
          {done && note && <span className="text-sm text-ink-3">{note}</span>}
        </div>
        {current && <p className="mt-1 max-w-xl text-ink-2">{text}</p>}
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
  if (!data) return <Page title={t('space.overview')} />
  const { organisation: org, steps } = data
  const ready = steps.profileComplete && steps.documentsProvided
  const refused = org.status === 'refused'
  // the first step that is not done is the one to act on
  const order: (keyof Steps)[] = ['emailConfirmed', 'profileComplete', 'documentsProvided', 'submitted', 'validated', 'totpEnabled', 'hasActiveKey']
  const at = refused ? 'submitted' : (order.find((k) => !steps[k]) ?? null)
  const is = (...keys: (keyof Steps)[]) => at !== null && keys.includes(at)
  return (
    <Page
      title={org.name}
      state={
        <>
          <OrgState status={org.status} />
          {steps.hasActiveKey && (
            <Status tone="ok" icon={CircleCheck}>
              {t('space.published')}
            </Status>
          )}
          {steps.hasActiveKey && (
            <a href={`/directory/${org.id}`} className="link inline-flex items-center gap-1 text-sm font-medium text-forest">
              {t('space.published.see')}
              <ArrowUpRight className="size-4 rtl:-scale-x-100" aria-hidden="true" />
            </a>
          )}
        </>
      }
    >
      {refused && (
        <Notice tone="alert" icon={CircleX} title={t('space.refused')}>
          {org.reviewNote}
          <span className="mt-1 block">{t('space.refused.fix')}</span>
        </Notice>
      )}
      {org.status === 'closed' && <Notice tone="neutral">{t('space.closed', { date: dates.date(org.closedOn) })}</Notice>}
      <Section title={t('space.steps')}>
        <ol className="border-t border-ink">
          <Step n={1} done={steps.emailConfirmed} current={is('emailConfirmed')} title={t('step.email')} text={t('step.email.text')} />
          <Step n={2} done={ready && !refused} current={is('profileComplete', 'documentsProvided') || (refused && !ready)} title={t('step.profile')} text={t('step.profile.text')}>
            <ButtonLink to="/account/organisation">
              {t('step.profile.go')}
              <ArrowRight className="rtl:-scale-x-100" aria-hidden="true" />
            </ButtonLink>
          </Step>
          <Step n={3} done={steps.submitted && !refused} current={(is('submitted') && ready) || (refused && ready)} title={t('step.submit')} text={t('step.submit.text')} note={t('step.submit.done', { date: dates.date(org.submittedAt) })}>
            <Button busy={submit.isPending} onClick={() => submit.mutate()}>
              {t(refused ? 'step.submit.again' : 'step.submit.go')}
            </Button>
            {submit.isError && (
              <p role="alert" className="text-sm text-wax-deep">
                {errorText(submit.error)}
              </p>
            )}
          </Step>
          <Step
            n={4}
            done={steps.validated}
            current={org.status === 'in_review'}
            title={t('step.validation')}
            text={t('step.validation.text')}
            note={t('step.validation.done', { date: dates.date(org.validatedAt), degree: org.verification ? t(`verification.${org.verification}` as Key) : '' })}
          />
          <Step n={5} done={steps.totpEnabled} current={steps.validated && !steps.totpEnabled} title={t('step.totp')} text={t('step.totp.text')}>
            <ButtonLink to="/account/security">
              {t('step.totp.go')}
              <ArrowRight className="rtl:-scale-x-100" aria-hidden="true" />
            </ButtonLink>
          </Step>
          <Step n={6} done={steps.hasActiveKey} current={steps.validated && steps.totpEnabled && !steps.hasActiveKey} title={t('step.key')} text={t('step.key.text')}>
            <ButtonLink to="/account/keys">
              {t('step.key.go')}
              <ArrowRight className="rtl:-scale-x-100" aria-hidden="true" />
            </ButtonLink>
          </Step>
        </ol>
      </Section>
    </Page>
  )
}

// ---- the file of the company and its supporting documents ---------------------------------

const KINDS: Doc['kind'][] = ['rc', 'nif', 'nis', 'statutes', 'mandate', 'other']
const size = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`)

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
  const cols = 'md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_5rem_7.5rem_2.25rem]'
  return (
    <Section title={t('doc.title')} text={t('doc.text')}>
      {documents.length === 0 ? (
        <Empty title={t('doc.none')} text={editable ? t('doc.none.fix') : undefined} />
      ) : (
        <Ruled head={[t('doc.col.file'), t('doc.kind'), t('doc.col.size'), t('doc.col.added'), '']} cols={cols}>
          {documents.map((d) => (
            <li key={d.id} className={cx(LINE, 'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-0.5 py-3', cols)}>
              <a href={`/api/organisation/documents/${d.id}/file`} target="_blank" rel="noreferrer" className="link truncate font-medium" dir="auto">
                {d.filename}
              </a>
              <span className="col-span-2 text-sm text-ink-3 md:hidden">
                {t(`doc.kind.${d.kind}` as Key)}, <bdi>{size(d.size)}</bdi>, {dates.date(d.uploadedAt)}
              </span>
              <span className="hidden text-ink-2 md:block">{t(`doc.kind.${d.kind}` as Key)}</span>
              <bdi className="hidden text-sm text-ink-2 md:block">{size(d.size)}</bdi>
              <span className="hidden text-sm text-ink-2 md:block">{dates.date(d.uploadedAt)}</span>
              <span className="col-start-2 row-start-1 md:col-start-auto md:row-start-auto">
                {editable && (
                  <button type="button" onClick={() => remove.mutate(d.id)} aria-label={t('doc.remove', { name: d.filename })} className="-my-1 rounded-control p-2 text-ink-3 transition-colors hover:bg-wax-pale hover:text-wax-deep">
                    <Trash2 className="size-4.5" aria-hidden="true" />
                  </button>
                )}
              </span>
            </li>
          ))}
        </Ruled>
      )}
      {editable && (
        <>
          <div className="mt-6 flex flex-wrap items-end gap-3">
            <div className="w-full max-w-sm">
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
            <input ref={input} type="file" accept="application/pdf,image/png,image/jpeg" className="sr-only" tabIndex={-1} aria-label={t('doc.add')} onChange={(e) => (setError(''), e.target.files?.[0] && add.mutate(e.target.files[0]))} />
            <Button variant="outline" busy={add.isPending} onClick={() => input.current?.click()}>
              <Upload aria-hidden="true" />
              {t('doc.add')}
            </Button>
          </div>
          {error ? (
            <p role="alert" className="mt-1.5 text-sm text-wax-deep">
              {error}
            </p>
          ) : (
            <p className="mt-1.5 text-sm text-ink-3">{t('doc.hint')}</p>
          )}
        </>
      )}
    </Section>
  )
}

function ProfileForm({ org }: { org: Organisation }) {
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
  const text = (key: keyof typeof form) => ({ value: form[key], onChange: (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value }) })
  return (
    <form onSubmit={submit} noValidate className="grid max-w-3xl gap-5">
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
        <Field label={t('id.dz:nif')} error={errors.identifiers}>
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
        {(f) => <Input {...f} {...text('website')} dir="ltr" placeholder="example.dz" />}
      </Field>
      <div className="flex items-center gap-4">
        <Button type="submit" busy={save.isPending}>
          {t('action.save')}
        </Button>
        <span role="status">
          {saved && (
            <Status tone="ok" icon={Check}>
              {t('action.saved')}
            </Status>
          )}
        </span>
      </div>
    </form>
  )
}

/** What the directory holds of a company, read and not typed: shown once the file can no longer be changed here. */
export function OrgFacts({ org }: { org: Pick<Organisation, 'name' | 'legalForm' | 'wilaya' | 'address' | 'website' | 'identifiers'> }) {
  const { t } = useI18n()
  const idName = useIdentifierName()
  const rows: [string, ReactNode][] = [
    [t('org.name'), <span key="v" dir="auto">{org.name}</span>],
    ...(
      [
        ['org.legalForm', org.legalForm],
        ['org.wilaya', org.wilaya],
      ] as [Key, string][]
    )
      .filter(([, v]) => v)
      .map(([k, v]): [string, ReactNode] => [t(k), v]),
    ...org.identifiers.map((i): [string, ReactNode] => [idName(i.scheme), <code key="v">{i.value}</code>]),
    ...(
      [
        ['org.address', org.address],
        ['org.website', org.website],
      ] as [Key, string][]
    )
      .filter(([, v]) => v)
      .map(([k, v]): [string, ReactNode] => [t(k), <span key="v" dir="auto">{v}</span>]),
  ]
  return <Facts rows={rows} />
}

export function OrganisationPage() {
  const { t } = useI18n()
  const { data } = useOrganisation()
  if (!data) return <Page title={t('space.organisation')} />
  const { organisation: org, documents } = data
  const editable = org.status === 'incomplete' || org.status === 'refused'
  return (
    <Page title={t('space.organisation')} state={<OrgState status={org.status} />} lead={t(editable ? 'space.organisation.lead' : org.status === 'in_review' ? 'org.locked.review' : 'org.locked')}>
      <Section title={t('org.details')}>{editable ? <ProfileForm key={org.id} org={org} /> : <OrgFacts org={org} />}</Section>
      <Documents documents={documents} editable={editable} />
    </Page>
  )
}
