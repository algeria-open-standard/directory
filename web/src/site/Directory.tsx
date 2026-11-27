import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Building2, CircleCheck, CircleSlash, CircleX, Clock, Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'

import { Weave } from '@/design/motifs'
import { Notice, CopyBox, cx, Status, Input, type Tone } from '@/design/ui'
import type { Key } from '@/i18n/en'
import { api, ApiError, type PublicKeyLine, type PublicOrganisation } from '@/lib/api'
import { useDates, useI18n } from '@/lib/i18n'

// The directory, as anyone sees it: the organisations that were validated and
// the keys they deposited, with the whole history of each key.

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

function Row({ org }: { org: PublicOrganisation }) {
  const { t } = useI18n()
  const name = useIdentifierName()
  const active = org.keys.filter((k) => k.status === 'active').length
  return (
    <li>
      <Link to={`/directory/${org.id}`} viewTransition className="group grid gap-x-6 gap-y-2 px-6 py-5 transition-colors hover:bg-forest-pale/40 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
        <span className="min-w-0">
          <span className="block truncate font-display text-xl font-semibold group-hover:text-forest" dir="auto">
            {org.name}
          </span>
          <span className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-sm text-ink-3">
            {org.identifiers.slice(0, 2).map((id) => (
              <span key={id.scheme}>
                {name(id.scheme)} <code className="text-ink-2">{id.value}</code>
              </span>
            ))}
          </span>
        </span>
        <span className="flex flex-wrap items-center gap-x-5 gap-y-1">
          {org.closedOn ? (
            <Status tone="neutral" icon={CircleSlash}>
              {t('org.closed')}
            </Status>
          ) : (
            <Status tone="ok" icon={CircleCheck}>
              {t(`verification.${org.verification}` as Key)}
            </Status>
          )}
          <span className="text-sm text-ink-3">{t('directory.keys', { count: active })}</span>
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
    <div className="relative isolate">
      <Weave className="absolute inset-x-0 top-0 -z-10 h-[30rem] rtl:-scale-x-100" opacity={0.45} fade="linear-gradient(to bottom, black, transparent)" />
      <div className="wrap max-w-4xl pt-10 pb-10 lg:pt-16">
        <h1 className="text-[clamp(2.2rem,5vw,3.6rem)]">{t('directory.title')}</h1>
        <p className="mt-4 max-w-2xl text-lg text-ink-2">{t('directory.lead')}</p>
        <div role="search" className="relative mt-9">
          <label htmlFor="q" className="sr-only">
            {t('directory.search.label')}
          </label>
          <Search className="pointer-events-none absolute start-5 top-1/2 size-5 -translate-y-1/2 text-ink-3" aria-hidden="true" />
          <Input id="q" type="search" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('directory.search.hint')} className="!h-14 !rounded-full ps-13 text-base shadow-(--shadow-card)" />
        </div>

        <div className="mt-8" aria-live="polite">
          {isError ? (
            <Notice tone="alert" icon={CircleX} title={t('error.server')}>
              {t('error.server.fix')}
            </Notice>
          ) : isLoading || !data ? (
            <div className="card grid gap-px overflow-hidden">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-20 animate-pulse bg-paper-2" />
              ))}
            </div>
          ) : data.length === 0 ? (
            <div className="card grid place-items-center px-6 py-14 text-center">
              <Building2 className="size-9 text-ink-3" aria-hidden="true" />
              <p className="mt-3 font-display text-2xl">{asked ? t('directory.none', { q: asked }) : t('directory.empty')}</p>
              <p className="mt-1 max-w-md text-ink-3">{asked ? t('directory.none.fix') : t('directory.empty.fix')}</p>
            </div>
          ) : (
            <>
              <p className="mb-3 px-1 text-sm text-ink-3">{asked ? t('directory.results', { count: data.length }) : t('directory.recent')}</p>
              <ul className="card divide-y divide-paper-3 overflow-hidden">
                {data.map((org) => (
                  <Row key={org.id} org={org} />
                ))}
              </ul>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

function KeyRow({ k }: { k: PublicKeyLine }) {
  const { t } = useI18n()
  const dates = useDates()
  const [tone, icon, label] = KEY_STATE[k.status]
  return (
    <li className="grid gap-3 px-6 py-5">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
        <Status tone={tone} icon={icon}>
          {t(label)}
        </Status>
        <span className="mono text-xs text-ink-3">{k.algorithm}</span>
      </div>
      <CopyBox text={k.kid} />
      <dl className="flex flex-wrap gap-x-8 gap-y-1 text-sm">
        <div className="flex gap-2">
          <dt className="text-ink-3">{t('key.from')}</dt>
          <dd>{dates.day(k.validFrom)}</dd>
        </div>
        {k.validUntil && (
          <div className="flex gap-2">
            <dt className="text-ink-3">{t('key.until')}</dt>
            <dd>{dates.day(k.validUntil)}</dd>
          </div>
        )}
        {k.revokedAt && (
          <div className="flex gap-2">
            <dt className="text-ink-3">{t('key.revokedSince')}</dt>
            <dd>
              {dates.day(k.revokedAt)}
              {k.revocationReason && <span className="text-ink-3">, {t(`revocation.${k.revocationReason}` as Key)}</span>}
            </dd>
          </div>
        )}
      </dl>
    </li>
  )
}

export function DirectoryOrganisation() {
  const { t } = useI18n()
  const dates = useDates()
  const name = useIdentifierName()
  const id = Number(useParams().id)
  const { data: org, isLoading, error } = useQuery({ queryKey: ['directory', 'organisation', id], queryFn: () => api.publicOrganisation(id), retry: false })
  const back = (
    <Link to="/directory" viewTransition className="link inline-flex items-center gap-1.5 text-sm text-ink-2">
      <ArrowLeft className="size-4 rtl:-scale-x-100" aria-hidden="true" />
      {t('directory.back')}
    </Link>
  )
  if (isLoading) return <div className="wrap max-w-4xl py-16">{back}</div>
  if (!org) {
    return (
      <div className="wrap max-w-4xl py-16">
        {back}
        <Notice tone="pending" icon={Clock} className="mt-6" title={t(error instanceof ApiError && error.status === 404 ? 'directory.notFound' : 'error.server')}>
          {t(error instanceof ApiError && error.status === 404 ? 'directory.notFound.fix' : 'error.server.fix')}
        </Notice>
      </div>
    )
  }
  return (
    <div className="wrap max-w-4xl pt-10 pb-10 lg:pt-14">
      {back}
      <header className="mt-6">
        <h1 className="text-[clamp(2rem,4.5vw,3.2rem)]" dir="auto">
          {org.name}
        </h1>
        <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2">
          <Status tone="ok" icon={CircleCheck}>
            {t(`verification.${org.verification}` as Key)}
          </Status>
          <span className="text-sm text-ink-3">{t('org.validatedOn', { date: dates.day(org.validatedAt) })}</span>
          {org.closedOn && (
            <Status tone="neutral" icon={CircleSlash}>
              {t('org.closedOn', { date: dates.day(org.closedOn) })}
            </Status>
          )}
        </div>
      </header>

      <dl className="card mt-8 grid gap-x-10 gap-y-4 p-6 sm:grid-cols-2">
        {org.legalForm && (
          <div>
            <dt className="text-sm text-ink-3">{t('org.legalForm')}</dt>
            <dd className="font-medium">{org.legalForm}</dd>
          </div>
        )}
        {org.identifiers.map((idn) => (
          <div key={idn.scheme}>
            <dt className="text-sm text-ink-3">{name(idn.scheme)}</dt>
            <dd>
              <code className="font-medium">{idn.value}</code>
            </dd>
          </div>
        ))}
      </dl>
      {org.closedOn && (
        <Notice tone="neutral" icon={CircleSlash} className="mt-4">
          {t('org.closed.note')}
        </Notice>
      )}

      <h2 className="mt-12 text-3xl">{t('org.keys')}</h2>
      <p className="mt-2 max-w-2xl text-ink-2">{t('org.keys.text')}</p>
      {org.keys.length === 0 ? (
        <div className="card mt-6 px-6 py-10 text-center text-ink-3">{t('org.keys.none')}</div>
      ) : (
        <ul className={cx('card mt-6 divide-y divide-paper-3 overflow-hidden')}>
          {org.keys.map((k) => (
            <KeyRow key={k.kid} k={k} />
          ))}
        </ul>
      )}
    </div>
  )
}
