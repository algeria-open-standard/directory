import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CircleX, LoaderCircle, Search } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link, Navigate, Outlet, useNavigate, useParams } from 'react-router-dom'

import { AuthFrame, useErrorText } from '@/auth/Auth'
import { Notice, Button, Field, Select, cx, Dialog, Input, TextArea } from '@/design/ui'
import { Empty, Facts, LINE, Page, Ruled, Section, Waiting, WorkShell } from '@/design/work'
import type { Key } from '@/i18n/en'
import { api, ApiError, type JournalLine, type OrgStatus, type Verification } from '@/lib/api'
import { useDates, useI18n } from '@/lib/i18n'
import { ADMIN, useAdmin, useSignOut } from '@/lib/session'
import { OrgFacts, OrgState, STATUS } from '@/space/Space'

// The administration of the directory: who asks to be validated, with what
// documents, and the acts of the directory. An administrator validates
// companies; it never touches a key. These pages are for the people who run
// the directory: dense, plain, and the decision always in sight.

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
        <Button type="submit" busy={busy}>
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
  return (
    <WorkShell
      label={t('admin.badge')}
      nav={t('admin.nav')}
      tabs={[
        { to: '/admin', end: true, text: t('admin.organisations') },
        { to: '/admin/journal', text: t('admin.journal') },
      ]}
      mail={admin.email}
      onSignOut={() => void signOut().then(() => navigate('/admin/sign-in'))}
    >
      <Outlet />
    </WorkShell>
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
  const cols = 'md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_8rem_6rem_3.5rem]'
  return (
    <Page title={t('admin.organisations')} width="full" dense>
      <div>
        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
          <div role="tablist" aria-label={t('admin.filter')} className="flex flex-wrap gap-x-6 gap-y-1">
            {FILTERS.map((s) => (
              <button key={s} role="tab" type="button" aria-selected={status === s} onClick={() => setStatus(s)} className={cx('relative py-2 text-base font-medium whitespace-nowrap transition-colors', status === s ? 'text-forest after:absolute after:inset-x-0 after:bottom-0.5 after:h-px after:bg-current' : 'text-ink-2 hover:text-ink')}>
                {t(STATUS[s][2])}
                {count[s] !== undefined && <span className="ms-1.5 text-sm font-normal text-ink-3">{count[s]}</span>}
              </button>
            ))}
          </div>
          <div className="relative w-full sm:w-72">
            <label htmlFor="aq" className="sr-only">
              {t('admin.search')}
            </label>
            <Search className="pointer-events-none absolute start-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-3" aria-hidden="true" />
            <Input id="aq" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('admin.search')} className="ps-10" />
          </div>
        </div>
        <div className="mt-5">
          {isLoading || !list ? (
            <Waiting />
          ) : list.length === 0 ? (
            <Empty title={t(status === 'in_review' ? 'admin.none.review' : 'admin.none')} />
          ) : (
            <Ruled head={[t('admin.col.company'), t('admin.contact'), t(status === 'in_review' ? 'admin.col.requested' : 'admin.col.registered'), t('doc.col.documents'), t('org.keys')]} cols={cols}>
              {list.map(({ organisation: org, contact, documents, keys }) => (
                <li key={org.id} className={LINE}>
                  <Link to={`/admin/organisations/${org.id}`} viewTransition className={cx('grid items-baseline gap-x-6 gap-y-0.5 py-3 transition-colors hover:text-forest', cols)}>
                    <span className="truncate font-medium" dir="auto">
                      {org.name}
                    </span>
                    <span className="truncate text-ink-2" dir="auto">
                      {contact?.fullName}
                    </span>
                    <bdi className="text-sm text-ink-2">{dates.date(status === 'in_review' ? (org.submittedAt ?? org.createdAt) : org.createdAt)}</bdi>
                    <span className="text-sm text-ink-3 md:hidden">{t('admin.counts', { documents, keys })}</span>
                    <span className="hidden text-sm text-ink-2 md:block">{documents}</span>
                    <span className="hidden text-sm text-ink-2 md:block">{keys}</span>
                  </Link>
                </li>
              ))}
            </Ruled>
          )}
        </div>
      </div>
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
  // the reason of a revocation is one of three words the pages know; any other reason is what a person wrote
  const reason = (text: string) => {
    const key = `revocation.${text}` as Key
    return t(key) === key ? text : t(key)
  }
  if (lines.length === 0) return <Empty title={t('admin.journal.none')} dense />
  const cols = named ? 'md:grid-cols-[10rem_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.2fr)]' : 'md:grid-cols-[10rem_minmax(0,1fr)_minmax(0,1.4fr)]'
  return (
    <Ruled head={[t('admin.col.when'), t('admin.col.act'), ...(named ? [t('admin.col.company')] : []), t('admin.col.by')]} cols={cols}>
      {lines.map((l) => (
        <li key={l.id} className={cx(LINE, 'grid items-baseline gap-x-6 gap-y-0.5 py-2.5', cols)}>
          <bdi className="text-sm text-ink-3">{dates.moment(l.at)}</bdi>
          <span className="font-medium">{act(l.action)}</span>
          {named && (
            <span className="min-w-0 truncate" dir="auto">
              {l.organisation && (
                <Link to={`/admin/organisations/${l.organisation.id}`} className="link text-ink-2" viewTransition>
                  {l.organisation.name}
                </Link>
              )}
            </span>
          )}
          <span className="min-w-0 text-sm text-ink-2" dir="auto">
            {l.actor.name || t(`actor.${l.actor.kind}` as Key)}
            {l.detail && typeof l.detail.reason === 'string' && l.detail.reason ? `, ${reason(l.detail.reason)}` : ''}
            {l.detail && typeof l.detail.kid === 'string' ? <code className="block truncate text-ink-3">{l.detail.kid}</code> : null}
          </span>
        </li>
      ))}
    </Ruled>
  )
}

export function AdminJournal() {
  const { t } = useI18n()
  const { data } = useQuery({ queryKey: ['admin', 'journal'], queryFn: api.adminJournal })
  return (
    <Page title={t('admin.journal')} width="full" dense lead={t('admin.journal.lead')}>
      {data ? <Journal lines={data} /> : <Waiting lines={6} />}
    </Page>
  )
}

type Act = 'validate' | 'refuse' | 'close'

export function AdminOrganisation() {
  const { t } = useI18n()
  const dates = useDates()
  const errorText = useErrorText()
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
  const back = { to: '/admin', text: t('admin.organisations') }
  if (!data) return <Page title="" back={back} width="full" dense />
  const { organisation: org, contact, documents, keys, journal } = data
  const person: [string, ReactNode][] = contact
    ? [
        [
          t('person.fullName'),
          <span key="v" dir="auto">
            {contact.fullName}
            {contact.role && <span className="text-ink-3">, {contact.role}</span>}
          </span>,
        ],
        [t('field.email'), <bdi key="v">{contact.email}</bdi>],
        ...(contact.phone ? ([[t('person.phone'), <bdi key="v">{contact.phone}</bdi>]] as [string, ReactNode][]) : []),
        [t('totp.title'), t(contact.totpEnabled ? 'totp.on' : 'totp.off')],
      ]
    : []
  return (
    <Page
      title={org.name}
      back={back}
      width="full"
      dense
      state={
        <>
          <OrgState status={org.status} />
          {org.verification && <span className="text-sm text-ink-2">{t(`verification.${org.verification}` as Key)}</span>}
          {org.submittedAt && <span className="text-sm text-ink-3">{t('admin.submitted', { date: dates.date(org.submittedAt) })}</span>}
        </>
      }
      action={
        <>
          {org.status === 'in_review' && (
            <>
              <Button variant="outline" onClick={() => open('refuse')}>
                {t('admin.refuse')}
              </Button>
              <Button onClick={() => open('validate')}>{t('admin.validate')}</Button>
            </>
          )}
          {org.status === 'validated' && (
            <Button variant="outline" onClick={() => open('close')}>
              {t('admin.close')}
            </Button>
          )}
        </>
      }
    >
      {org.reviewNote && (
        <Notice tone="neutral" title={t('admin.note')}>
          {org.reviewNote}
        </Notice>
      )}
      <div className="grid gap-x-10 gap-y-8 lg:grid-cols-12">
        <div className="grid content-start gap-8 lg:col-span-7">
          <Section title={t('org.profile')} dense>
            <OrgFacts org={org} />
          </Section>
          {contact && (
            <Section title={t('admin.contact')} dense>
              <Facts rows={person} />
            </Section>
          )}
        </div>
        <div className="grid content-start gap-8 lg:col-span-5">
          <Section title={t('doc.title')} dense>
            {documents.length === 0 ? (
              <Empty title={t('doc.none')} dense />
            ) : (
              <Ruled>
                {documents.map((d) => (
                  <li key={d.id} className={cx(LINE, 'grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-6 gap-y-0.5 py-2.5')}>
                    <a href={`/api/admin/documents/${d.id}/file`} target="_blank" rel="noreferrer" className="link truncate font-medium" dir="auto">
                      {d.filename}
                    </a>
                    <bdi className="text-sm text-ink-3">{dates.date(d.uploadedAt)}</bdi>
                    <span className="col-span-2 text-sm text-ink-2">{t(`doc.kind.${d.kind}` as Key)}</span>
                  </li>
                ))}
              </Ruled>
            )}
          </Section>
          <Section title={t('org.keys')} dense>
            {keys.length === 0 ? (
              <Empty title={t('org.keys.none')} dense />
            ) : (
              <Ruled>
                {keys.map((k) => (
                  <li key={k.id} className={cx(LINE, 'grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-6 py-2.5')}>
                    <code className="truncate text-sm" title={k.kid}>
                      {k.kid}
                    </code>
                    <span className="text-sm text-ink-2">{t(`key.${k.status === 'pending_proof' ? 'pending' : k.status}` as Key)}</span>
                  </li>
                ))}
              </Ruled>
            )}
          </Section>
        </div>
      </div>
      <Section title={t('admin.journal')} dense>
        <Journal lines={journal} named={false} />
      </Section>

      {act && (
        <Dialog
          open
          onClose={() => setAct(null)}
          onSubmit={submit}
          title={t(`admin.${act}.title` as Key)}
          about={<span dir="auto">{org.name}</span>}
          consequence={t(`admin.${act}.text` as Key)}
          actions={
            <>
              <Button variant="quiet" onClick={() => setAct(null)}>
                {t('action.cancel')}
              </Button>
              <Button type="submit" variant={act === 'validate' ? 'solid' : 'danger'} busy={run.isPending}>
                {t(`admin.${act}` as Key)}
              </Button>
            </>
          }
        >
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
        </Dialog>
      )}
    </Page>
  )
}
