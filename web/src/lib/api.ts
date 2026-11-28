// The server of the directory, as API.md describes it.

export class ApiError extends Error {
  status: number
  code: string
  field?: string
  extra: Record<string, unknown>
  constructor(status: number, code: string, message: string, field?: string, extra: Record<string, unknown> = {}) {
    super(message)
    this.status = status
    this.code = code
    this.field = field
    this.extra = extra
  }
}

async function fail(res: Response): Promise<never> {
  let body: { error?: { code?: string; message?: string; field?: string } & Record<string, unknown> } = {}
  try {
    body = await res.json()
  } catch {
    // an answer without a body: the status says it all
  }
  const { code = res.status === 401 ? 'unauthorized' : 'server', message = res.statusText, field, ...extra } = body.error ?? {}
  throw new ApiError(res.status, code, message, field, extra)
}

export async function request<T>(method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    credentials: 'same-origin',
    headers: { Accept: 'application/json', ...(method === 'GET' ? {} : { 'X-AOS': '1' }), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!res.ok) return fail(res)
  if (res.status === 204) return undefined as T
  return (await res.json()) as T
}

/** Sends a file as it is: the body is the file. */
export async function upload<T>(path: string, file: File): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'X-AOS': '1', 'Content-Type': file.type || 'application/octet-stream', 'X-File-Name': encodeURIComponent(file.name) },
    body: file,
  })
  if (!res.ok) return fail(res)
  return (await res.json()) as T
}

// ---- objects -------------------------------------------------------------------------------

export interface Identifier {
  scheme: string
  value: string
}
export type OrgStatus = 'unconfirmed' | 'incomplete' | 'in_review' | 'validated' | 'refused' | 'closed'
export type Verification = 'declared' | 'documents' | 'in_person'

export interface Organisation {
  id: number
  name: string
  legalForm: string
  country: string
  wilaya: string
  address: string
  website: string
  identifiers: Identifier[]
  status: OrgStatus
  verification: Verification | null
  reviewNote: string
  submittedAt: string | null
  validatedAt: string | null
  closedOn: string | null
  createdAt: string
}
export interface User {
  id: number
  fullName: string
  role: string
  email: string
  phone: string
  lang: 'en' | 'ar'
  emailConfirmed: boolean
  totpEnabled: boolean
  lastLoginAt: string | null
}
export interface Doc {
  id: number
  kind: 'rc' | 'nif' | 'nis' | 'statutes' | 'mandate' | 'other'
  filename: string
  mediaType: string
  size: number
  uploadedAt: string
}
export type KeyStatus = 'pending_proof' | 'active' | 'closed' | 'revoked'
export interface Jwk {
  kty: string
  crv: string
  x: string
  y?: string
}
export interface DirectoryKey {
  id: number
  kid: string
  jwk: Jwk
  algorithm: 'EdDSA' | 'ES256'
  label: string
  status: KeyStatus
  challenge: string | null
  challengeExpiresAt: string | null
  registeredAt: string | null
  validFrom: string | null
  validUntil: string | null
  revokedAt: string | null
  revocationReason: 'compromised' | 'ceased' | 'error' | null
  /** How many seals the directory witnessed for this key, and when the last one. */
  witnessed: number
  lastWitnessedAt: string | null
}
/** A seal the directory witnessed for a key, as its holder is shown it. */
export interface Witnessed {
  fingerprint: string
  witnessedAt: string
  log: { seq: number; hash: string }
  receipt: string
}
export interface PublicKeyLine {
  kid: string
  algorithm: 'EdDSA' | 'ES256'
  status: Exclude<KeyStatus, 'pending_proof'>
  validFrom: string | null
  validUntil: string | null
  revokedAt: string | null
  revocationReason: string | null
}
export interface PublicOrganisation {
  id: number
  name: string
  legalForm: string
  country: string
  wilaya: string
  website: string
  identifiers: Identifier[]
  verification: Verification
  validatedAt: string
  closedOn: string | null
  keys: PublicKeyLine[]
}
export interface Steps {
  emailConfirmed: boolean
  profileComplete: boolean
  documentsProvided: boolean
  submitted: boolean
  validated: boolean
  totpEnabled: boolean
  hasActiveKey: boolean
}
export interface Me {
  user: User
  organisation: Organisation
}
export interface Admin {
  id: number
  name: string
  email: string
  totpEnabled: boolean
}
export interface JournalLine {
  id: number
  at: string
  actor: { kind: string; name: string }
  organisation: { id: number; name: string } | null
  action: string
  detail: Record<string, unknown> | null
}
export interface Meta {
  directoryKey: { kid: string; jwk: Jwk }
  counts: { organisations: number; keys: number }
  log: { size: number; head: string | null }
}

export interface SignUp {
  organisation: Pick<Organisation, 'name' | 'legalForm' | 'wilaya' | 'address' | 'website' | 'identifiers'>
  person: Pick<User, 'fullName' | 'role' | 'email' | 'phone'>
  password: string
  lang: 'en' | 'ar'
}

export const api = {
  meta: () => request<Meta>('GET', '/meta'),
  search: (q: string) => request<PublicOrganisation[]>('GET', `/directory/search?q=${encodeURIComponent(q)}`),
  publicOrganisation: (id: number) => request<PublicOrganisation>('GET', `/directory/organisations/${id}`),

  me: () => request<Me>('GET', '/auth/me'),
  signUp: (body: SignUp) => request<void>('POST', '/auth/signup', body),
  confirm: (token: string) => request<Me>('POST', '/auth/confirm', { token }),
  resend: (email: string) => request<void>('POST', '/auth/resend', { email }),
  signIn: (email: string, password: string, code?: string) => request<Me>('POST', '/auth/login', { email, password, ...(code ? { code } : {}) }),
  signOut: () => request<void>('POST', '/auth/logout'),
  forgot: (email: string) => request<void>('POST', '/auth/forgot', { email }),
  reset: (token: string, password: string) => request<void>('POST', '/auth/reset', { token, password }),
  changePassword: (current: string, next: string) => request<void>('POST', '/account/password', { current, next }),
  totpStart: () => request<{ secret: string; otpauthUrl: string }>('POST', '/account/totp/start'),
  totpConfirm: (code: string) => request<{ recoveryCodes: string[] }>('POST', '/account/totp/confirm', { code }),
  totpDisable: (password: string, code: string) => request<void>('POST', '/account/totp/disable', { password, code }),

  organisation: () => request<{ organisation: Organisation; documents: Doc[]; steps: Steps }>('GET', '/organisation'),
  saveOrganisation: (body: Pick<Organisation, 'name' | 'legalForm' | 'wilaya' | 'address' | 'website' | 'identifiers'>) => request<Organisation>('PUT', '/organisation', body),
  addDocument: (kind: Doc['kind'], file: File) => upload<Doc>(`/organisation/documents?kind=${kind}`, file),
  removeDocument: (id: number) => request<void>('DELETE', `/organisation/documents/${id}`),
  submit: () => request<Organisation>('POST', '/organisation/submit'),

  keys: () => request<DirectoryKey[]>('GET', '/keys'),
  depositKey: (jwk: Jwk, label: string) => request<DirectoryKey>('POST', '/keys', { jwk, label }),
  proveKey: (id: number, proof: string) => request<DirectoryKey>('POST', `/keys/${id}/prove`, { proof }),
  closeKey: (id: number, code: string) => request<DirectoryKey>('POST', `/keys/${id}/close`, { code }),
  revokeKey: (id: number, reason: string, code: string, since?: string) => request<DirectoryKey>('POST', `/keys/${id}/revoke`, { reason, code, ...(since ? { since } : {}) }),
  dropKey: (id: number) => request<void>('DELETE', `/keys/${id}`),
  keyWitnesses: (id: number) => request<{ total: number; receipts: Witnessed[] }>('GET', `/keys/${id}/witnesses`),

  adminMe: () => request<{ admin: Admin }>('GET', '/admin/me'),
  adminSignIn: (email: string, password: string, code?: string) => request<{ admin: Admin }>('POST', '/admin/login', { email, password, ...(code ? { code } : {}) }),
  adminSignOut: () => request<void>('POST', '/admin/logout'),
  adminOverview: () => request<{ counts: Record<'inReview' | 'validated' | 'refused' | 'closed' | 'incomplete' | 'keysActive' | 'keysRevoked', number> }>('GET', '/admin/overview'),
  adminOrganisations: (status: string, q: string) => request<{ organisation: Organisation; contact: User | null; documents: number; keys: number }[]>('GET', `/admin/organisations?status=${status}&q=${encodeURIComponent(q)}`),
  adminOrganisation: (id: number) => request<{ organisation: Organisation; contact: User | null; documents: Doc[]; keys: DirectoryKey[]; journal: JournalLine[] }>('GET', `/admin/organisations/${id}`),
  adminValidate: (id: number, verification: Verification, note: string) => request<Organisation>('POST', `/admin/organisations/${id}/validate`, { verification, note }),
  adminRefuse: (id: number, reason: string) => request<Organisation>('POST', `/admin/organisations/${id}/refuse`, { reason }),
  adminClose: (id: number, closedOn: string, note: string) => request<Organisation>('POST', `/admin/organisations/${id}/close`, { closedOn, note }),
  adminJournal: () => request<JournalLine[]>('GET', '/admin/journal'),
}
