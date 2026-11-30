import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, CircleCheck, CircleDashed, CircleSlash, CircleX, Plus, ShieldAlert, ShieldCheck, Upload } from 'lucide-react'
import { useRef, useState, type FormEvent } from 'react'
import { renderSVG } from 'uqr'

import { useErrorText } from '@/auth/Auth'
import { Notice, Button, Field, Select, CopyBox, Copyable, Status, Dialog, ButtonLink, Input, TextArea, cx, type Tone } from '@/design/ui'
import { Empty, LINE, Page, Ruled, Section } from '@/design/work'
import type { Key } from '@/i18n/en'
import { api, ApiError, type DirectoryKey, type Jwk } from '@/lib/api'
import { useDates, useI18n } from '@/lib/i18n'
import { ME, useMe } from '@/lib/session'

import { ORG, useOrganisation } from './Space'

const KEYS = ['keys'] as const

const STATE: Record<DirectoryKey['status'], [Tone, typeof CircleCheck, Key]> = {
  pending_proof: ['pending', CircleDashed, 'key.pending'],
  active: ['ok', CircleCheck, 'key.active'],
  closed: ['neutral', CircleSlash, 'key.closed'],
  revoked: ['alert', CircleX, 'key.revoked'],
}

const COLS = 'lg:grid-cols-[minmax(0,1fr)_9rem_13rem]'

/**
 * A key, as a line of the table: what it is, its state, its validity; under
 * them, the seals the directory witnessed for it and what can be done to it.
 * The witnessed seals are where a holder finds a seal it did not make: nobody
 * else is shown which key a seal was dated for.
 */
function KeyLine({ k, onProve, onDrop, onEnd }: { k: DirectoryKey; onProve: () => void; onDrop: () => void; onEnd: (how: 'close' | 'revoke') => void }) {
  const { t } = useI18n()
  const dates = useDates()
  const [open, setOpen] = useState(false)
  const { data } = useQuery({ queryKey: [...KEYS, k.id, 'witnesses', k.witnessed], queryFn: () => api.keyWitnesses(k.id), enabled: open })
  const [tone, icon, label] = STATE[k.status]
  const cols = 'sm:grid-cols-[11rem_minmax(0,1fr)_6rem]'
  return (
    <li className={cx(LINE, 'grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-6 gap-y-2 py-4', COLS)}>
      <div className="min-w-0">
        <p className="flex flex-wrap items-baseline gap-x-3">
          <span className="font-medium" dir="auto">
            {k.label || t('key.unnamed')}
          </span>
          <span className="mono text-sm text-ink-3">{k.algorithm}</span>
        </p>
        <Copyable text={k.kid} className="mt-0.5" />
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
        {k.status === 'pending_proof' && <span className="block text-ink-3">{t('key.pending.text')}</span>}
      </p>
      <div className="col-span-full flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        {k.status === 'pending_proof' ? (
          <span />
        ) : k.witnessed === 0 ? (
          <p className="text-sm text-ink-3">{t('key.witnessed.none')}</p>
        ) : (
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-2">
            <span>
              {t('key.witnessed', { count: k.witnessed })}
              {k.lastWitnessedAt && <span className="text-ink-3">, {t('key.witnessed.last', { date: dates.moment(k.lastWitnessedAt) })}</span>}
            </span>
            <Button size="small" variant="quiet" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
              {t(open ? 'key.witnessed.hide' : 'key.witnessed.show')}
            </Button>
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {k.status === 'pending_proof' && (
            <>
              <Button size="small" variant="quiet" onClick={onDrop}>
                {t('key.drop')}
              </Button>
              <Button size="small" onClick={onProve}>
                {t('deposit.prove')}
              </Button>
            </>
          )}
          {(k.status === 'active' || k.status === 'closed') && (
            <Button size="small" variant="quiet" className="text-wax-deep" onClick={() => onEnd('revoke')}>
              {t('key.revoke')}
            </Button>
          )}
          {k.status === 'active' && (
            <Button size="small" variant="outline" onClick={() => onEnd('close')}>
              {t('key.close')}
            </Button>
          )}
        </div>
      </div>
      {open && data && (
        <div className="rise col-span-full">
          <Ruled head={[t('key.witnessed.col.when'), t('key.witnessed.col.seal'), t('key.witnessed.col.log')]} cols={cols} className="!border-ink/25">
            {data.receipts.map((w) => (
              <li key={w.log.seq} className={cx(LINE, 'grid gap-x-6 gap-y-0.5 py-2.5 text-sm sm:items-baseline', cols)}>
                <bdi>{dates.moment(w.witnessedAt)}</bdi>
                <code className="truncate text-ink-2" title={w.fingerprint}>
                  {w.fingerprint.slice(0, 24)}…{w.fingerprint.slice(-8)}
                </code>
                <span className="text-ink-3">{t('key.witnessed.entry', { seq: w.log.seq })}</span>
              </li>
            ))}
          </Ruled>
          <p className="mt-2 max-w-2xl text-sm text-ink-3">
            {t('key.witnessed.text')}
            {data.total > data.receipts.length && <> {t('key.witnessed.latest')}</>}
          </p>
        </div>
      )}
    </li>
  )
}

/** Reads what was pasted or chosen: a public key file of the reference tool ({ kid, jwk }) or a bare JWK. Never a private key. */
function readKey(text: string): { jwk?: Jwk; problem?: Key } {
  let value: { jwk?: Jwk & { d?: string } } & Jwk & { d?: string }
  try {
    value = JSON.parse(text)
  } catch {
    return { problem: 'deposit.notJson' }
  }
  const jwk = value.jwk ?? value
  if (jwk.d) return { problem: 'deposit.private' }
  const ok = (jwk.kty === 'OKP' && jwk.crv === 'Ed25519' && jwk.x) || (jwk.kty === 'EC' && jwk.crv === 'P-256' && jwk.x && jwk.y)
  if (!ok) return { problem: 'deposit.notKey' }
  return { jwk: jwk.kty === 'OKP' ? { kty: jwk.kty, crv: jwk.crv, x: jwk.x } : { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y } }
}

/** Depositing a key: the public key, then the proof that its private key is held. */
function DepositDialog({ pending, onClose }: { pending: DirectoryKey | null; onClose: () => void }) {
  const { t } = useI18n()
  const errorText = useErrorText()
  const qc = useQueryClient()
  const file = useRef<HTMLInputElement>(null)
  const [key, setKey] = useState<DirectoryKey | null>(pending)
  const [text, setText] = useState('')
  const [label, setLabel] = useState('')
  const [proof, setProof] = useState('')
  const [error, setError] = useState('')
  const done = () => void qc.invalidateQueries({ queryKey: KEYS })
  const deposit = useMutation({
    mutationFn: (jwk: Jwk) => api.depositKey(jwk, label.trim()),
    onSuccess: (created) => (setKey(created), setError(''), done()),
    onError: (err) => setError(err instanceof ApiError && err.code === 'key_exists' ? t('deposit.exists') : errorText(err)),
  })
  const prove = useMutation({
    mutationFn: () => api.proveKey(key!.id, proof.trim()),
    onSuccess: () => (done(), void qc.invalidateQueries({ queryKey: ORG }), onClose()),
    onError: (err) => {
      // an expired challenge comes back with a new one: the same screen, a new line to sign
      if (err instanceof ApiError && err.code === 'challenge_expired' && typeof err.extra.challenge === 'string') {
        setKey({ ...key!, challenge: err.extra.challenge })
        setProof('')
        setError(t('deposit.expired'))
      } else setError(err instanceof ApiError && err.code === 'proof_invalid' ? t('deposit.proofInvalid') : errorText(err))
    },
  })
  const first = (e: FormEvent) => {
    e.preventDefault()
    const { jwk, problem } = readKey(text)
    if (!jwk) return setError(t(problem!))
    deposit.mutate(jwk)
  }
  const second = (e: FormEvent) => {
    e.preventDefault()
    if (proof.trim().split('.').length !== 3) return setError(t('deposit.proofShape'))
    prove.mutate()
  }
  const cancel = (
    <Button variant="quiet" onClick={onClose}>
      {t('action.cancel')}
    </Button>
  )
  if (!key) {
    return (
      <Dialog
        open
        onClose={onClose}
        onSubmit={first}
        title={t('deposit.title')}
        wide
        actions={
          <>
            {cancel}
            <Button type="submit" busy={deposit.isPending}>
              {t('action.continue')}
              <ArrowRight className="rtl:-scale-x-100" aria-hidden="true" />
            </Button>
          </>
        }
      >
        <div className="text-ink-2">
          <p>{t('deposit.text')}</p>
          <p className="mt-2">
            {t('deposit.signer')}{' '}
            <a href="/signer" target="_blank" rel="noreferrer" className="link font-medium text-forest">
              {t('deposit.signer.get')}
            </a>
          </p>
        </div>
        <CopyBox label={t('deposit.make')} text="aos keygen --out key.json" />
        {error && (
          <Notice tone="alert" icon={CircleX}>
            {error}
          </Notice>
        )}
        <div className="grid gap-2">
          <Field label={t('deposit.key')} hint={t('deposit.key.hint')}>
            {(f) => <TextArea {...f} value={text} onChange={(e) => setText(e.target.value)} dir="ltr" className="mono text-sm" placeholder='{ "kid": "…", "jwk": { "kty": "OKP", "crv": "Ed25519", "x": "…" } }' spellCheck={false} />}
          </Field>
          <input ref={file} type="file" accept="application/json,.json" className="sr-only" tabIndex={-1} aria-label={t('deposit.file')} onChange={(e) => void e.target.files?.[0]?.text().then(setText)} />
          <Button variant="outline" size="small" className="justify-self-start" onClick={() => file.current?.click()}>
            <Upload aria-hidden="true" />
            {t('deposit.file')}
          </Button>
        </div>
        <Field label={t('deposit.label')} hint={t('deposit.label.hint')} optional>
          {(f) => <Input {...f} value={label} maxLength={80} onChange={(e) => setLabel(e.target.value)} />}
        </Field>
      </Dialog>
    )
  }
  return (
    <Dialog
      open
      onClose={onClose}
      onSubmit={second}
      title={t('deposit.prove')}
      about={<code className="block truncate">{key.kid}</code>}
      wide
      actions={
        <>
          {cancel}
          <Button type="submit" busy={prove.isPending}>
            {t('deposit.publish')}
          </Button>
        </>
      }
    >
      <p className="text-ink-2">{t('deposit.prove.text')}</p>
      <CopyBox label={t('deposit.challenge')} text={key.challenge ?? ''} wrap />
      <CopyBox label={t('deposit.command')} text={`aos prove --key key.json --challenge "${key.challenge ?? ''}"`} wrap />
      {error && (
        <Notice tone={prove.isError && error === t('deposit.expired') ? 'pending' : 'alert'} icon={CircleX}>
          {error}
        </Notice>
      )}
      <Field label={t('deposit.proof')} hint={t('deposit.proof.hint')}>
        {(f) => <TextArea {...f} autoFocus value={proof} onChange={(e) => setProof(e.target.value)} dir="ltr" className="mono text-sm break-all" spellCheck={false} />}
      </Field>
    </Dialog>
  )
}

/** Ending a key: replaced (closed from now) or not to be believed from a date (revoked). Both ask for the code of the account. */
function EndKeyDialog({ target, onClose }: { target: { key: DirectoryKey; how: 'close' | 'revoke' }; onClose: () => void }) {
  const { t } = useI18n()
  const errorText = useErrorText()
  const qc = useQueryClient()
  const [code, setCode] = useState('')
  const [reason, setReason] = useState('compromised')
  const [since, setSince] = useState('')
  const [error, setError] = useState('')
  const revoke = target.how === 'revoke'
  const act = useMutation({
    mutationFn: () => (revoke ? api.revokeKey(target.key.id, reason, code.trim(), since ? new Date(since).toISOString() : undefined) : api.closeKey(target.key.id, code.trim())),
    onSuccess: () => (void qc.invalidateQueries({ queryKey: KEYS }), void qc.invalidateQueries({ queryKey: ORG }), onClose()),
    onError: (err) => setError(errorText(err)),
  })
  return (
    <Dialog
      open
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault()
        setError('')
        act.mutate()
      }}
      title={t(revoke ? 'key.revoke.title' : 'key.close.title')}
      about={
        <>
          <span dir="auto">{target.key.label || t('key.unnamed')}</span>
          <code className="block truncate">{target.key.kid}</code>
        </>
      }
      consequence={t(revoke ? 'key.revoke.text' : 'key.close.text')}
      actions={
        <>
          <Button variant="quiet" onClick={onClose}>
            {t('action.cancel')}
          </Button>
          <Button type="submit" variant={revoke ? 'danger' : 'solid'} busy={act.isPending}>
            {t(revoke ? 'key.revoke' : 'key.close')}
          </Button>
        </>
      }
    >
      {/* which of the two a key calls for: a key nobody else holds is replaced, a key someone else may hold is revoked */}
      <p className="text-ink-2">{t(revoke ? 'key.revoke.when' : 'key.close.when')}</p>
      {error && (
        <Notice tone="alert" icon={CircleX}>
          {error}
        </Notice>
      )}
      {revoke && (
        <>
          <Field label={t('key.reason')}>
            {(f) => (
              <Select {...f} value={reason} onChange={(e) => setReason(e.target.value)}>
                {['compromised', 'ceased', 'error'].map((r) => (
                  <option key={r} value={r}>
                    {t(`revocation.${r}` as Key)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t('key.since')} hint={t('key.since.hint')} optional>
            {(f) => <Input {...f} type="datetime-local" value={since} max={new Date().toISOString().slice(0, 16)} onChange={(e) => setSince(e.target.value)} dir="ltr" />}
          </Field>
        </>
      )}
      <Field label={t('field.code')} hint={t('field.code.hint')}>
        {(f) => <Input {...f} autoFocus inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} dir="ltr" className="mono tracking-[0.3em]" />}
      </Field>
    </Dialog>
  )
}

export function KeysPage() {
  const { t } = useI18n()
  const qc = useQueryClient()
  const { data: org } = useOrganisation()
  const ready = !!org?.steps.validated && !!org?.steps.totpEnabled
  const { data: keys = [] } = useQuery({ queryKey: KEYS, queryFn: api.keys, enabled: !!org?.steps.validated })
  const [deposit, setDeposit] = useState<{ pending: DirectoryKey | null } | null>(null)
  const [ending, setEnding] = useState<{ key: DirectoryKey; how: 'close' | 'revoke' } | null>(null)
  const drop = useMutation({ mutationFn: api.dropKey, onSuccess: () => qc.invalidateQueries({ queryKey: KEYS }) })
  if (!org) return <Page title={t('space.keys')} width="wide" />
  const add = (
    <Button onClick={() => setDeposit({ pending: null })}>
      <Plus aria-hidden="true" />
      {t('deposit.title')}
    </Button>
  )
  return (
    <Page title={t('space.keys')} width="wide" lead={t('space.keys.lead')} action={ready && keys.length > 0 ? add : undefined}>
      {!org.steps.validated ? (
        <Empty
          title={t('keys.needValidated')}
          text={t('keys.needValidated.fix')}
          action={
            <ButtonLink to="/account" variant="outline">
              {t('space.overview')}
            </ButtonLink>
          }
        />
      ) : !org.steps.totpEnabled ? (
        <Empty title={t('keys.needTotp')} text={t('keys.needTotp.fix')} action={<ButtonLink to="/account/security">{t('step.totp.go')}</ButtonLink>} />
      ) : keys.length === 0 ? (
        <Empty title={t('keys.none')} text={t('keys.none.text')} action={add} />
      ) : null}
      {keys.length > 0 && (
        <Ruled from="lg" head={[t('key.col.key'), t('key.col.state'), t('key.col.validity')]} cols={COLS}>
          {keys.map((k) => (
            <KeyLine key={k.id} k={k} onProve={() => setDeposit({ pending: k })} onDrop={() => drop.mutate(k.id)} onEnd={(how) => setEnding({ key: k, how })} />
          ))}
        </Ruled>
      )}
      {org.steps.validated && <p className="max-w-2xl text-sm text-ink-3">{t('keys.never')}</p>}
      {deposit && <DepositDialog pending={deposit.pending} onClose={() => setDeposit(null)} />}
      {ending && <EndKeyDialog target={ending} onClose={() => setEnding(null)} />}
    </Page>
  )
}

// ---- the security of the account ---------------------------------------------------------------

function TwoFactor() {
  const { t } = useI18n()
  const errorText = useErrorText()
  const qc = useQueryClient()
  const { data: me } = useMe()
  const [setup, setSetup] = useState<{ secret: string; otpauthUrl: string } | null>(null)
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [codes, setCodes] = useState<string[] | null>(null)
  const [off, setOff] = useState(false)
  const [error, setError] = useState('')
  const refresh = () => (void qc.invalidateQueries({ queryKey: ME }), void qc.invalidateQueries({ queryKey: ORG }))
  const start = useMutation({ mutationFn: api.totpStart, onSuccess: (s) => (setSetup(s), setError('')), onError: (err) => setError(errorText(err)) })
  const confirm = useMutation({
    mutationFn: () => api.totpConfirm(code.trim()),
    onSuccess: (out) => (setCodes(out.recoveryCodes), setSetup(null), setCode(''), refresh()),
    onError: (err) => setError(errorText(err)),
  })
  const disable = useMutation({
    mutationFn: () => api.totpDisable(password, code.trim()),
    onSuccess: () => (setOff(false), setCode(''), setPassword(''), refresh()),
    onError: (err) => setError(err instanceof ApiError && err.code === 'keys_need_totp' ? t('totp.keysNeed') : errorText(err)),
  })
  const enabled = !!me?.user.totpEnabled
  return (
    <Section
      title={t('totp.title')}
      text={t('totp.text')}
      action={
        <Status tone={enabled ? 'ok' : 'pending'} icon={enabled ? ShieldCheck : ShieldAlert}>
          {t(enabled ? 'totp.on' : 'totp.off')}
        </Status>
      }
    >
      <div className="grid justify-items-start gap-5">
        {error && !off && (
          <Notice tone="alert" icon={CircleX}>
            {error}
          </Notice>
        )}
        {codes && (
          <Notice tone="ok" title={t('totp.codes')} className="w-full max-w-xl">
            <p>{t('totp.codes.text')}</p>
            <div className="mt-3">
              <CopyBox text={codes.join('\n')} wrap />
            </div>
            <Button size="small" variant="outline" className="mt-3" onClick={() => setCodes(null)}>
              {t('totp.codes.done')}
            </Button>
          </Notice>
        )}
        {!enabled && !setup && !codes && (
          <Button busy={start.isPending} onClick={() => start.mutate()}>
            {t('totp.enable')}
          </Button>
        )}
        {setup && (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              setError('')
              confirm.mutate()
            }}
            noValidate
            className="grid w-full max-w-3xl items-start gap-6 sm:grid-cols-[auto_minmax(0,1fr)]"
          >
            {/* the QR code holds the secret: it is drawn here and sent nowhere */}
            <div className="w-44 rounded-card border border-paper-3 bg-white p-3" role="img" aria-label={t('totp.qr')} dangerouslySetInnerHTML={{ __html: renderSVG(setup.otpauthUrl, { border: 1 }) }} />
            <div className="grid gap-5">
              <p className="text-ink-2">{t('totp.scan')}</p>
              <CopyBox label={t('totp.secret')} text={setup.secret} />
              <Field label={t('field.code')} hint={t('totp.code.hint')}>
                {(f) => <Input {...f} autoFocus inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} dir="ltr" className="mono max-w-48 tracking-[0.3em]" />}
              </Field>
              <div className="flex gap-3">
                <Button type="submit" busy={confirm.isPending}>
                  {t('totp.confirm')}
                </Button>
                <Button variant="quiet" onClick={() => (setSetup(null), setCode(''), setError(''))}>
                  {t('action.cancel')}
                </Button>
              </div>
            </div>
          </form>
        )}
        {enabled && !codes && (
          <Button variant="outline" size="small" onClick={() => (setOff(true), setError(''), setCode(''))}>
            {t('totp.disable')}
          </Button>
        )}
      </div>
      {off && (
        <Dialog
          open
          onClose={() => setOff(false)}
          onSubmit={(e) => {
            e.preventDefault()
            setError('')
            disable.mutate()
          }}
          title={t('totp.disable')}
          consequence={t('totp.disable.text')}
          actions={
            <>
              <Button variant="quiet" onClick={() => setOff(false)}>
                {t('action.cancel')}
              </Button>
              <Button type="submit" variant="danger" busy={disable.isPending}>
                {t('totp.disable.go')}
              </Button>
            </>
          }
        >
          {error && (
            <Notice tone="alert" icon={CircleX}>
              {error}
            </Notice>
          )}
          <Field label={t('field.password')}>{(f) => <Input {...f} autoFocus type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} dir="ltr" />}</Field>
          <Field label={t('field.code')}>{(f) => <Input {...f} inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} dir="ltr" className="mono tracking-[0.3em]" />}</Field>
        </Dialog>
      )}
    </Section>
  )
}

function PasswordForm() {
  const { t } = useI18n()
  const errorText = useErrorText()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [again, setAgain] = useState('')
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const change = useMutation({
    mutationFn: () => api.changePassword(current, next),
    onSuccess: () => (setDone(true), setCurrent(''), setNext(''), setAgain('')),
    onError: (err) => setError(err instanceof ApiError && err.code === 'credentials' ? t('password.wrong') : errorText(err)),
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    setError('')
    setDone(false)
    if (next.length < 10) return setError(t('error.password'))
    if (next !== again) return setError(t('error.again'))
    change.mutate()
  }
  return (
    <Section title={t('password.title')}>
      <form onSubmit={submit} noValidate className="grid max-w-3xl gap-5">
        {error && (
          <Notice tone="alert" icon={CircleX}>
            {error}
          </Notice>
        )}
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label={t('password.current')}>{(f) => <Input {...f} type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} dir="ltr" />}</Field>
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label={t('field.password.new')} hint={t('field.password.hint')}>
            {(f) => <Input {...f} type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} dir="ltr" />}
          </Field>
          <Field label={t('field.again')}>{(f) => <Input {...f} type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} dir="ltr" />}</Field>
        </div>
        <div className="flex items-center gap-4">
          <Button type="submit" busy={change.isPending}>
            {t('password.submit')}
          </Button>
          <span role="status">
            {done && (
              <Status tone="ok" icon={CircleCheck}>
                {t('password.changed')}
              </Status>
            )}
          </span>
        </div>
      </form>
    </Section>
  )
}

export function SecurityPage() {
  const { t } = useI18n()
  return (
    <Page title={t('space.security')} lead={t('space.security.lead')}>
      <TwoFactor />
      <PasswordForm />
    </Page>
  )
}
