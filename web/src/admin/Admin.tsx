import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, CircleCheck, CircleX, FileText, LoaderCircle, LogOut, Search } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, Navigate, NavLink, Outlet, useNavigate, useParams } from 'react-router-dom'

import { AuthFrame, useErrorText } from '@/auth/Auth'
import { Notice, Button, Field, Select, cx, Status, Dialog, Input, TextArea } from '@/design/ui'
import type { Key } from '@/i18n/en'
import { api, ApiError, type JournalLine, type OrgStatus, type Verification } from '@/lib/api'
import { useDates, useI18n } from '@/lib/i18n'
import { ADMIN, useAdmin, useSignOut } from '@/lib/session'
import { useIdentifierName } from '@/site/Directory'
import { LanguageSwitch, Brand } from '@/site/Shell'
import { Page, STATUS } from '@/space/Space'

// The administration of the directory: who asks to be validated, with what
// documents, and the acts of the directory. An administrator validates
// organisations; it never touches a key.

export function AdminSignIn() {
  const { t } = useI18n()
  const errorText = useErrorText()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const { data: admin } = useAdmin()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [needCode, setNeedCode] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const codeRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (needCode) codeRef.current?.focus()
  }, [needCode])
  if (admin) return <Navigate to="/admin" replace />
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const out = await api.adminSignIn(email.trim(), password, needCode ? code.trim() : undefined)
      qc.setQueryData(ADMIN, out.admin)
      void navigate('/admin', { viewTransition: true })
    } catch (err) {
      if (err instanceof ApiError && err.code === 'totp_required') setNeedCode(true)
      else setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <AuthFrame title={t('admin.signin')} lead={t('admin.signin.lead')}>
      <form onSubmit={submit} noValidate className="grid gap-5">
        {error && (
          <Notice tone="alert" icon={CircleX}>
            {error}
          </Notice>
        )}
        {!needCode ? (
          <>
            <Field label={t('field.email')}>{(f) => <Input {...f} type="email" autoComplete="username" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} dir="ltr" />}</Field>
            <Field label={t('field.password')}>{(f) => <Input {...f} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} dir="ltr" />}</Field>
          </>
        ) : (
          <Field label={t('field.code')} hint={t('field.code.hint')}>
            {(f) => <Input {...f} ref={codeRef} inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} dir="ltr" className="mono tracking-[0.3em]" />}
          </Field>
        )}
        <Button type="submit" size="large" busy={busy}>
          {t(needCode ? 'signin.confirm' : 'signin.submit')}
        </Button>
      </form>
    </AuthFrame>
  )
}

export default function AdminLayout() {
  const { t } = useI18n()
  const { data: admin, isLoading } = useAdmin()
  const signOut = useSignOut('admin')
  const navigate = useNavigate()
  if (isLoading) return <div className="grid min-h-svh place-items-center"><LoaderCircle className="size-7 animate-spin text-forest" aria-hidden="true" /></div>
  if (!admin) return <Navigate to="/admin/sign-in" replace />
  const tab = ({ isActive }: { isActive: boolean }) => cx('relative px-1 py-4 text-[0.95rem] font-medium whitespace-nowrap transition-colors', isActive ? 'text-paper after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-brass-light' : 'text-paper/65 hover:text-paper')
  return (
    <div className="flex min-h-svh flex-col">
      <header className="bg-night text-paper">
        <div className="wrap flex h-18 items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <Brand light compact />
            <span className="hidden rounded-full border border-white/15 px-3 py-1 text-xs font-medium text-paper/75 sm:block">{t('admin.badge')}</span>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden text-sm text-paper/75 sm:block" dir="ltr">
              {admin.email}
            </span>
            <LanguageSwitch light />
            <Button variant="quiet" size="small" className="!text-paper hover:!bg-white/10" onClick={() => void signOut().then(() => navigate('/admin/sign-in'))}>
              <LogOut aria-hidden="true" />
              <span className="hidden sm:inline">{t('action.signout')}</span>
            </Button>
          </div>
        </div>
        <nav aria-label={t('admin.nav')} className="wrap flex gap-7 overflow-x-auto">
          <NavLink to="/admin" end className={tab} viewTransition>
            {t('admin.organisations')}
          </NavLink>
          <NavLink to="/admin/journal" className={tab} viewTransition>
            {t('admin.journal')}
          </NavLink>
        </nav>
      </header>
      <main className="flex-1">
        <Outlet />
      </main>
    </div>
  )
}

const FILTERS: OrgStatus[] = ['in_review', 'validated', 'refused', 'incomplete', 'closed']

export function AdminOrganisations() {
  const { t } = useI18n()
  const dates = useDates()
  const [status, setStatus] = useState<OrgStatus>('in_review')
  const [q, setQ] = useState('')
  const { data: overview } = useQuery({ queryKey: ['admin', 'overview'], queryFn: api.adminOverview })
  const { data: list, isLoading } = useQuery({ queryKey: ['admin', 'organisations', status, q], queryFn: () => api.adminOrganisations(status, q.trim()), placeholderData: (previous) => previous })
  const count: Record<OrgStatus, number | undefined> = { in_review: overview?.counts.inReview, validated: overview?.counts.validated, refused: overview?.counts.refused, incomplete: overview?.counts.incomplete, closed: overview?.counts.closed, unconfirmed: undefined }
  return (
    <Page title={t('admin.organisations')} lead={t('admin.organisations.lead')}>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div role="tablist" aria-label={t('admin.filter')} className="flex flex-wrap gap-x-6 gap-y-1 border-b border-paper-3">
          {FILTERS.map((s) => (
            <button key={s} role="tab" type="button" aria-selected={status === s} onClick={() => setStatus(s)} className={cx('relative -mb-px px-0.5 pb-3 text-[0.95rem] font-medium transition-colors', status === s ? 'text-forest after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-forest' : 'text-ink-2 hover:text-ink')}>
              {t(STATUS[s][2])}
              {count[s] !== undefined && <span className="ms-1.5 text-sm text-ink-3">{count[s]}</span>}
            </button>
          ))}
        </div>
        <div className="relative w-full sm:w-64">
          <label htmlFor="aq" className="sr-only">
            {t('admin.search')}
          </label>
          <Search className="pointer-events-none absolute start-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-3" aria-hidden="true" />
          <Input id="aq" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('admin.search')} className="ps-10" />
        </div>
      </div>
      {isLoading || !list ? (
        <div className="card h-40 animate-pulse bg-paper-2" />
      ) : list.length === 0 ? (
        <div className="card px-6 py-14 text-center text-ink-3">{t(status === 'in_review' ? 'admin.none.review' : 'admin.none')}</div>
      ) : (
        <ul className="card divide-y divide-paper-3 overflow-hidden">
          {list.map(({ organisation: org, contact, documents, keys }) => (
            <li key={org.id}>
              <Link to={`/admin/organisations/${org.id}`} viewTransition className="grid gap-x-6 gap-y-1 px-6 py-4 transition-colors hover:bg-forest-pale/40 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto] sm:items-center">
                <span className="min-w-0">
                  <span className="block truncate font-semibold" dir="auto">
                    {org.name}
                  </span>
                  <span className="block truncate text-sm text-ink-3" dir="auto">
                    {contact?.fullName}
                  </span>
                </span>
                <span className="text-sm text-ink-3">
                  {org.submittedAt ? t('admin.submitted', { date: dates.day(org.submittedAt) }) : t('admin.created', { date: dates.day(org.createdAt) })}
                </span>
                <span className="text-sm text-ink-3">{t('admin.counts', { documents, keys })}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Page>
  )
}

/** A line of the journal in words; an act the page does not know is shown by its name. */
function useActText() {
  const { t } = useI18n()
  return (action: string) => {
    const key = `act.${action}` as Key
    const text = t(key)
    return text === key ? action : text
  }
}

function Journal({ lines, named = true }: { lines: JournalLine[]; named?: boolean }) {
  const { t } = useI18n()
  const dates = useDates()
  const act = useActText()
  if (lines.length === 0) return <p className="text-ink-3">{t('admin.journal.none')}</p>
  return (
    <ul className="divide-y divide-paper-3">
      {lines.map((l) => (
        <li key={l.id} className="grid gap-x-6 gap-y-0.5 py-3 sm:grid-cols-[11rem_minmax(0,1fr)]">
          <span className="text-sm text-ink-3">{dates.moment(l.at)}</span>
          <span className="min-w-0">
            <span className="font-medium">{act(l.action)}</span>
            {named && l.organisation && (
              <Link to={`/admin/organisations/${l.organisation.id}`} className="link ms-2 text-ink-2" dir="auto" viewTransition>
                {l.organisation.name}
              </Link>
            )}
            <span className="block text-sm text-ink-3" dir="auto">
              {l.actor.name || t(`actor.${l.actor.kind}` as Key)}
              {l.detail && typeof l.detail.reason === 'string' && l.detail.reason ? `, ${l.detail.reason}` : ''}
              {l.detail && typeof l.detail.kid === 'string' ? <code className="ms-2 text-xs">{l.detail.kid}</code> : null}
            </span>
          </span>
        </li>
      ))}
    </ul>
  )
}

export function AdminJournal() {
  const { t } = useI18n()
  const { data } = useQuery({ queryKey: ['admin', 'journal'], queryFn: api.adminJournal })
  return (
    <Page title={t('admin.journal')} lead={t('admin.journal.lead')}>
      <div className="card px-6 py-3">{data ? <Journal lines={data} /> : <div className="h-32 animate-pulse" />}</div>
    </Page>
  )
}

type Act = 'validate' | 'refuse' | 'close'

export function AdminOrganisation() {
  const { t } = useI18n()
  const dates = useDates()
  const errorText = useErrorText()
  const idName = useIdentifierName()
  const qc = useQueryClient()
  const id = Number(useParams().id)
  const { data } = useQuery({ queryKey: ['admin', 'organisation', id], queryFn: () => api.adminOrganisation(id) })
  const [act, setAct] = useState<Act | null>(null)
  const [verification, setVerification] = useState<Verification>('documents')
  const [note, setNote] = useState('')
  const [closedOn, setClosedOn] = useState('')
  const [error, setError] = useState('')
  const run = useMutation({
    mutationFn: () => (act === 'validate' ? api.adminValidate(id, verification, note.trim()) : act === 'refuse' ? api.adminRefuse(id, note.trim()) : api.adminClose(id, closedOn, note.trim())),
    onSuccess: () => {
      setAct(null)
      setNote('')
      void qc.invalidateQueries({ queryKey: ['admin'] })
    },
    onError: (err) => setError(errorText(err)),
  })
  const open = (which: Act) => (setAct(which), setNote(''), setError(''))
  const submit = (e: FormEvent) => {
    e.preventDefault()
    setError('')
    if (act === 'refuse' && !note.trim()) return setError(t('admin.refuse.need'))
    if (act === 'close' && !closedOn) return setError(t('admin.close.need'))
    run.mutate()
  }
  const back = (
    <Link to="/admin" viewTransition className="link inline-flex items-center gap-1.5 text-sm text-ink-2">
      <ArrowLeft className="size-4 rtl:-scale-x-100" aria-hidden="true" />
      {t('admin.organisations')}
    </Link>
  )
  if (!data) return <div className="wrap max-w-4xl py-10">{back}</div>
  const { organisation: org, contact, documents, keys, journal } = data
  const [tone, icon, label] = STATUS[org.status]
  return (
    <div className="wrap max-w-4xl py-10 lg:py-14">
      {back}
      <header className="mt-5 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-[clamp(1.9rem,4vw,2.75rem)]" dir="auto">
            {org.name}
          </h1>
          <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-1">
            <Status tone={tone} icon={icon}>
              {t(label)}
            </Status>
            {org.verification && <span className="text-sm text-ink-3">{t(`verification.${org.verification}` as Key)}</span>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {org.status === 'in_review' && (
            <>
              <Button onClick={() => open('validate')}>
                <CircleCheck aria-hidden="true" />
                {t('admin.validate')}
              </Button>
              <Button variant="outline" onClick={() => open('refuse')}>
                {t('admin.refuse')}
              </Button>
            </>
          )}
          {org.status === 'validated' && (
            <Button variant="outline" onClick={() => open('close')}>
              {t('admin.close')}
            </Button>
          )}
        </div>
      </header>

      {org.reviewNote && (
        <Notice tone="neutral" className="mt-6" title={t('admin.note')}>
          {org.reviewNote}
        </Notice>
      )}

      <div className="mt-8 grid gap-6">
        <section className="card grid gap-x-10 gap-y-4 p-6 sm:grid-cols-2">
          <h2 className="text-2xl sm:col-span-2">{t('org.profile')}</h2>
          {(
            [
              ['org.legalForm', org.legalForm],
              ['org.wilaya', org.wilaya],
              ['org.address', org.address],
              ['org.website', org.website],
            ] as [Key, string][]
          )
            .filter(([, v]) => v)
            .map(([k, v]) => (
              <div key={k}>
                <p className="text-sm text-ink-3">{t(k)}</p>
                <p className="font-medium" dir="auto">
                  {v}
                </p>
              </div>
            ))}
          {org.identifiers.map((i) => (
            <div key={i.scheme}>
              <p className="text-sm text-ink-3">{idName(i.scheme)}</p>
              <code className="font-medium">{i.value}</code>
            </div>
          ))}
        </section>

        {contact && (
        <section className="card grid gap-x-10 gap-y-4 p-6 sm:grid-cols-2">
          <h2 className="text-2xl sm:col-span-2">{t('admin.contact')}</h2>
          <div>
            <p className="text-sm text-ink-3">{t('person.fullName')}</p>
            <p className="font-medium" dir="auto">
              {contact.fullName}
              {contact.role && <span className="text-ink-3">, {contact.role}</span>}
            </p>
          </div>
          <div>
            <p className="text-sm text-ink-3">{t('field.email')}</p>
            <p className="font-medium" dir="ltr">
              {contact.email}
            </p>
          </div>
          {contact.phone && (
            <div>
              <p className="text-sm text-ink-3">{t('person.phone')}</p>
              <p className="font-medium" dir="ltr">
                {contact.phone}
              </p>
            </div>
          )}
          <div>
            <p className="text-sm text-ink-3">{t('totp.title')}</p>
            <p className="font-medium">{t(contact.totpEnabled ? 'totp.on' : 'totp.off')}</p>
          </div>
        </section>
        )}

        <section className="card p-6">
          <h2 className="text-2xl">{t('doc.title')}</h2>
          {documents.length === 0 ? (
            <p className="mt-3 text-ink-3">{t('doc.none')}</p>
          ) : (
            <ul className="mt-4 divide-y divide-paper-3 rounded-2xl border border-paper-3">
              {documents.map((d) => (
                <li key={d.id} className="flex items-center gap-4 px-4 py-3">
                  <FileText className="size-5 shrink-0 text-forest" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <a href={`/api/admin/documents/${d.id}/file`} target="_blank" rel="noreferrer" className="link block truncate font-medium" dir="auto">
                      {d.filename}
                    </a>
                    <span className="block text-sm text-ink-3">
                      {t(`doc.kind.${d.kind}` as Key)}, {dates.day(d.uploadedAt)}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card p-6">
          <h2 className="text-2xl">{t('org.keys')}</h2>
          {keys.length === 0 ? (
            <p className="mt-3 text-ink-3">{t('org.keys.none')}</p>
          ) : (
            <ul className="mt-4 grid gap-3">
              {keys.map((k) => (
                <li key={k.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
                  <code className="min-w-0 truncate text-sm">{k.kid}</code>
                  <span className="text-sm text-ink-3">{t(`key.${k.status === 'pending_proof' ? 'pending' : k.status}` as Key)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card px-6 py-5">
          <h2 className="text-2xl">{t('admin.journal')}</h2>
          <div className="mt-2">
            <Journal lines={journal} named={false} />
          </div>
        </section>
      </div>

      {act && (
        <Dialog open onClose={() => setAct(null)} title={t(`admin.${act}.title` as Key)}>
          <form onSubmit={submit} noValidate className="grid gap-5">
            <p className="text-ink-2">{t(`admin.${act}.text` as Key)}</p>
            {error && (
              <Notice tone="alert" icon={CircleX}>
                {error}
              </Notice>
            )}
            {act === 'validate' && (
              <Field label={t('admin.degree')} hint={t('admin.degree.hint')}>
                {(f) => (
                  <Select {...f} value={verification} onChange={(e) => setVerification(e.target.value as Verification)}>
                    {(['documents', 'in_person', 'declared'] as Verification[]).map((v) => (
                      <option key={v} value={v}>
                        {t(`verification.${v}` as Key)}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            )}
            {act === 'close' && (
              <Field label={t('admin.closedOn')}>{(f) => <Input {...f} type="date" value={closedOn} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setClosedOn(e.target.value)} dir="ltr" className="max-w-48" />}</Field>
            )}
            <Field label={t(act === 'refuse' ? 'admin.reason' : 'admin.note')} hint={act === 'refuse' ? t('admin.reason.hint') : undefined} optional={act !== 'refuse'}>
              {(f) => <TextArea {...f} value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} />}
            </Field>
            <div className="flex justify-end gap-3">
              <Button variant="quiet" onClick={() => setAct(null)}>
                {t('action.cancel')}
              </Button>
              <Button type="submit" variant={act === 'validate' ? 'solid' : 'danger'} busy={run.isPending}>
                {t(`admin.${act}` as Key)}
              </Button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  )
}
