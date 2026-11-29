import { useQuery } from '@tanstack/react-query'
import { CircleCheck, CircleSlash, CircleX, Search } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'

import { ButtonLink, Copyable, Input, Notice, Status, cx, type Tone } from '@/design/ui'
import { Empty, Facts, LINE, Page, Ruled, Section, Waiting } from '@/design/work'
import type { Key } from '@/i18n/en'
import { api, ApiError, type PublicKeyLine, type PublicOrganisation } from '@/lib/api'
import { useDates, useI18n } from '@/lib/i18n'

// The directory, as anyone sees it: the companies that were validated and the
// keys they deposited, with the whole history of each key. Both pages are
// ruled tables, drawn as the account draws its own.

export function useIdentifierName() {
  const { t } = useI18n()
  return (scheme: string) => {
    const key = `id.${scheme}` as Key
    const text = t(key)
    return text === key ? scheme : text
  }
}

const KEY_STATE: Record<PublicKeyLine['status'], [Tone, typeof CircleCheck, Key]> = {
  active: ['ok', CircleCheck, 'key.active'],
  closed: ['neutral', CircleSlash, 'key.closed'],
  revoked: ['alert', CircleX, 'key.revoked'],
}

// the columns of the list, from the width where they stand side by side
const COLS = 'lg:grid-cols-[minmax(0,1fr)_9rem_12rem_5.5rem_6.5rem]'

/**
 * A company, as a line of the list. Narrow, the name and its state stand on
 * the first line and the rest follows in one line of small letters; wide, the
 * same pieces take their columns.
 */
function Row({ org }: { org: PublicOrganisation }) {
  const { t } = useI18n()
  const dates = useDates()
  const name = useIdentifierName()
  const form = [org.legalForm, org.wilaya && t('directory.wilaya', { code: org.wilaya })].filter(Boolean).join(', ')
  const active = org.keys.filter((k) => k.status === 'active').length
  return (
    <li className={LINE}>
      <Link to={`/directory/${org.id}`} viewTransition className={cx('group grid items-baseline gap-x-6 gap-y-1 py-3.5', COLS)}>
        <span className="min-w-0 lg:order-1">
          <span className="block font-medium underline-offset-4 group-hover:text-forest group-hover:underline lg:truncate" dir="auto">
            {org.name}
          </span>
          <span className="mt-0.5 flex flex-wrap gap-x-4 text-sm text-ink-3">
            {org.identifiers.slice(0, 2).map((id, i) => (
              <span key={id.scheme} className={i > 0 ? 'max-sm:hidden' : undefined}>
                {name(id.scheme)} <code className="text-ink-2">{id.value}</code>
              </span>
            ))}
          </span>
        </span>
        <span className="flex flex-wrap items-center gap-x-4 gap-y-0.5 text-sm text-ink-2 lg:contents">
          <span className="lg:order-3">
            {org.closedOn ? (
              <Status tone="neutral" icon={CircleSlash}>
                {t('org.closed')}
              </Status>
            ) : (
              <Status tone="ok" icon={CircleCheck}>
                {t(`verification.${org.verification}` as Key)}
              </Status>
            )}
          </span>
          <span className="lg:order-2">
            {form}
          </span>
          <span className="lg:order-4">
            <span className="lg:hidden">{t('directory.keys', { count: active })}</span>
            <span className="hidden tabular-nums lg:inline">{active}</span>
          </span>
          <span className="lg:order-5">
            <span className="lg:hidden">{t('directory.col.validated')} </span>
            <bdi>{dates.date(org.validatedAt)}</bdi>
          </span>
        </span>
      </Link>
    </li>
  )
}

export function DirectoryList() {
  const { t } = useI18n()
  const [params, setParams] = useSearchParams()
  const [q, setQ] = useState(params.get('q') ?? '')
  const asked = params.get('q') ?? ''
  // the address follows what is typed, a moment after the typing stops
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (q.trim() !== asked) setParams(q.trim() ? { q: q.trim() } : {}, { replace: true })
    }, 280)
    return () => window.clearTimeout(timer)
  }, [q, asked, setParams])
  const { data, isLoading, isError } = useQuery({ queryKey: ['directory', asked], queryFn: () => api.search(asked), placeholderData: (previous) => previous })

  return (
    <div className="wrap max-w-5xl pt-10 pb-10 lg:pt-14">
      <h1 className="text-title">{t('directory.title')}</h1>
      <p className="mt-3 max-w-2xl text-ink-2">{t('directory.lead')}</p>
      <div role="search" className="relative mt-8 max-w-2xl">
        <label htmlFor="q" className="sr-only">
          {t('directory.search.label')}
        </label>
        <Search className="pointer-events-none absolute start-3.5 top-1/2 size-5 -translate-y-1/2 text-ink-3" aria-hidden="true" />
        <Input id="q" type="search" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('directory.search.hint')} className="ps-11" />
      </div>

      <div className="mt-10" aria-live="polite">
        {isError ? (
          <Notice tone="alert" icon={CircleX} title={t('error.server')}>
            {t('error.server.fix')}
          </Notice>
        ) : isLoading || !data ? (
          <Waiting />
        ) : data.length === 0 ? (
          <Empty title={asked ? t('directory.none', { q: asked }) : t('directory.empty')} text={asked ? t('directory.none.fix') : t('directory.empty.fix')} />
        ) : (
          <>
            <p className="mb-3 text-sm text-ink-3">{asked ? t('directory.results', { count: data.length }) : t('directory.recent')}</p>
            <Ruled from="lg" cols={COLS} head={[t('directory.col.company'), t('directory.col.form'), t('directory.col.verification'), t('directory.col.keys'), t('directory.col.validated')]}>
              {data.map((org) => (
                <Row key={org.id} org={org} />
              ))}
            </Ruled>
          </>
        )}
      </div>
    </div>
  )
}

const KEY_COLS = 'lg:grid-cols-[minmax(0,1fr)_9rem_13rem]'

/** A key, as a line of the table: its identifier, its state, and from when to when it is to be believed. */
function KeyLine({ k }: { k: PublicKeyLine }) {
  const { t } = useI18n()
  const dates = useDates()
  const [tone, icon, label] = KEY_STATE[k.status]
  return (
    <li className={cx(LINE, 'grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-6 gap-y-1.5 py-3.5', KEY_COLS)}>
      <div className="min-w-0">
        <Copyable text={k.kid} />
        <p className="mono mt-0.5 text-sm text-ink-3">{k.algorithm}</p>
      </div>
      <Status tone={tone} icon={icon} className="col-start-2 row-start-1 mt-0.5 lg:col-start-auto lg:row-start-auto">
        {t(label)}
      </Status>
      <p className="col-span-2 text-sm text-ink-2 lg:col-span-1 lg:mt-0.5">
        {k.validFrom && (
          <span className="block">
            {t('key.from')} <bdi>{dates.date(k.validFrom)}</bdi>
          </span>
        )}
        {k.validUntil && (
          <span className="block">
            {t('key.until')} <bdi>{dates.date(k.validUntil)}</bdi>
          </span>
        )}
        {k.revokedAt && (
          <span className="block text-wax-deep">
            {t('key.revokedSince')} <bdi>{dates.date(k.revokedAt)}</bdi>
            {k.revocationReason ? `, ${t(`revocation.${k.revocationReason}` as Key)}` : ''}
          </span>
        )}
      </p>
    </li>
  )
}

export function DirectoryOrganisation() {
  const { t } = useI18n()
  const dates = useDates()
  const name = useIdentifierName()
  const id = Number(useParams().id)
  const { data: org, isLoading, error } = useQuery({ queryKey: ['directory', 'organisation', id], queryFn: () => api.publicOrganisation(id), retry: false })
  const back = { to: '/directory', text: t('directory.back') }

  if (isLoading) {
    return (
      <div className="pb-10">
        <Page title={t('directory.title')} back={back}>
          <Waiting />
        </Page>
      </div>
    )
  }
  if (!org) {
    const missing = error instanceof ApiError && error.status === 404
    return (
      <div className="pb-10">
        <Page title={t(missing ? 'directory.notFound' : 'error.server')} lead={t(missing ? 'directory.notFound.fix' : 'error.server.fix')} back={back}>
          <div>
            <ButtonLink to="/directory" variant="outline">
              {t('directory.again')}
            </ButtonLink>
          </div>
        </Page>
      </div>
    )
  }

  const facts: [string, ReactNode][] = []
  if (org.legalForm) facts.push([t('org.legalForm'), org.legalForm])
  if (org.wilaya) facts.push([t('org.wilaya'), <bdi key="wilaya">{org.wilaya}</bdi>])
  for (const idn of org.identifiers) facts.push([name(idn.scheme), <code key={idn.scheme}>{idn.value}</code>])
  if (org.website) facts.push([t('org.website'), <code key="website">{org.website}</code>])

  return (
    <div className="pb-10">
      <Page
        title={org.name}
        back={back}
        state={
          <>
            {org.closedOn ? (
              <Status tone="neutral" icon={CircleSlash}>
                {t('org.closedOn', { date: dates.date(org.closedOn) })}
              </Status>
            ) : (
              <Status tone="ok" icon={CircleCheck}>
                {t(`verification.${org.verification}` as Key)}
              </Status>
            )}
            <span className="text-sm text-ink-3">{t('org.validatedOn', { date: dates.date(org.validatedAt) })}</span>
          </>
        }
      >
        <div>
          <Facts rows={facts} />
          {org.closedOn && <p className="mt-3 max-w-2xl text-sm text-ink-2">{t('org.closed.note')}</p>}
        </div>
        <Section title={t('org.keys')} text={t('org.keys.text')}>
          {org.keys.length === 0 ? (
            <Empty dense title={t('org.keys.none')} />
          ) : (
            <Ruled from="lg" cols={KEY_COLS} head={[t('key.col.key'), t('key.col.state'), t('key.col.validity')]}>
              {org.keys.map((k) => (
                <KeyLine key={k.kid} k={k} />
              ))}
            </Ruled>
          )}
        </Section>
      </Page>
    </div>
  )
}
