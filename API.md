# AOS directory: the contract between the server and the web application

This file is the single agreement between `server/` (Go) and `web/` (React).
Either side changes it first, then the code.

The directory is what `spec/trust.md` section 5 of the standard describes: a
public directory of the public keys of adopting organisations. An organisation
opens an account, the account is validated by an administrator of the
directory, the organisation deposits public keys it created itself and proves
it holds the private key. The directory never creates, receives or keeps a
private key.

## Running

| | Development | Tests |
| --- | --- | --- |
| API | `127.0.0.1:8190` | `127.0.0.1:8191` |
| Web (Vite) | `127.0.0.1:5183`, proxies everything below to the API | `127.0.0.1:5184` |
| Database | `aos_directory` | `aos_directory_test` |

Both databases live in the Postgres of the machine (`postgres://payroll:payroll@127.0.0.1:5440/<name>?sslmode=disable`).
Environment of the server: `DATABASE_URL`, `ADDR`, `PUBLIC_URL` (the address
people see, used in e-mails and in challenges), `DATA_DIR` (documents and keys
of the directory, default `data`), `DATA_KEY` (32 bytes in base64 that encrypt
what is in `DATA_DIR`; in development a key is created beside the data, with a
warning), `SMTP_HOST`… (without it e-mails are written to the log).
`server -admin <e-mail>` creates or resets an administrator and prints a
password once.

## Conventions

- JSON in, JSON out, UTF-8. Dates and times are RFC 3339 in UTC; a date alone is `YYYY-MM-DD`.
- A session is a cookie: `aos_session` for an organisation's user, `aos_admin`
  for an administrator of the directory (HttpOnly, SameSite=Lax, Secure when
  `PUBLIC_URL` is https). The two never mix: an administrator route refuses a
  user session and the reverse.
- Every request that changes something (POST, PUT, DELETE) must carry the header
  `X-AOS: 1`. A request without it is refused with `403 csrf`.
- An error is `{ "error": { "code": "snake_case", "message": "for a developer, in English", "field": "optional" } }`.
  The web application writes the message people read from the code, in English and in Arabic.
- Codes used everywhere: `unauthorized` (401), `forbidden` (403), `not_found` (404),
  `invalid` (400, with `field`), `rate_limited` (429), `too_large` (413), `conflict` (409).
- An identifier of an organisation is `{ "scheme": "dz:nif", "value": "…" }`; schemes
  accepted: `dz:nif`, `dz:nis`, `dz:rc`, `dz:cnas-employer`, `domain`. Values are kept without spaces.

## Objects

```jsonc
// Organisation, as its own user and an administrator see it
{
  "id": 12,
  "name": "SARL Atlas Conseil",
  "legalForm": "SARL",
  "country": "DZ",
  "wilaya": "16",                    // two digits, optional
  "address": "…",
  "website": "atlas-conseil.dz",     // optional
  "identifiers": [{ "scheme": "dz:nif", "value": "…" }, { "scheme": "dz:rc", "value": "…" }],
  "status": "incomplete",            // unconfirmed | incomplete | in_review | validated | refused | closed
  "verification": null,              // declared | documents | in_person, once validated
  "reviewNote": "",                  // why it was refused, as written to the organisation
  "submittedAt": null, "validatedAt": null, "closedOn": null,
  "createdAt": "…"
}

// User of an organisation
{ "id": 3, "fullName": "…", "role": "Manager", "email": "…", "phone": "…", "lang": "en",
  "emailConfirmed": true, "totpEnabled": false, "lastLoginAt": "…" }

// Supporting document of an organisation
{ "id": 9, "kind": "rc", "filename": "registre.pdf", "mediaType": "application/pdf", "size": 120394, "uploadedAt": "…" }
// kinds: rc (registre du commerce), nif, nis, statutes, mandate (pouvoir du signataire), other

// Key, as its organisation sees it
{
  "id": 5,
  "kid": "4qe6Wy0zTEqxNYqpYDzp98xeRibXYfR_NvdCpnbyVHI",
  "jwk": { "kty": "OKP", "crv": "Ed25519", "x": "…" },
  "algorithm": "EdDSA",              // EdDSA | ES256
  "label": "Cachet 2027",
  "status": "active",                // pending_proof | active | closed | revoked
  "challenge": null,                 // the text to sign, while pending_proof
  "challengeExpiresAt": null,
  "registeredAt": "…", "validFrom": "…", "validUntil": null,
  "revokedAt": null, "revocationReason": null   // compromised | ceased | error
}

// Organisation, as the public sees it (only validated or closed organisations are public)
{
  "id": 12, "name": "…", "legalForm": "SARL", "country": "DZ", "wilaya": "16", "website": "…",
  "identifiers": [ … ],
  "verification": "documents", "validatedAt": "…", "closedOn": null,
  "keys": [{ "kid": "…", "algorithm": "EdDSA", "status": "active", "validFrom": "…", "validUntil": null, "revokedAt": null, "revocationReason": null }]
}
```

## Public

| | |
| --- | --- |
| `GET /api/meta` | `{ "directoryKey": { "kid", "jwk" }, "counts": { "organisations", "keys" }, "log": { "size", "head" } }` |
| `GET /api/directory/search?q=` | Up to 20 public organisations whose name, identifier or key identifier matches. An empty `q` gives the most recently validated. |
| `GET /api/directory/organisations/{id}` | One public organisation, `404` otherwise |

### The protocol of the directory (what a verifier reads)

Stable addresses, outside `/api`, cacheable, open to every origin
(`Access-Control-Allow-Origin: *`):

| | Payload |
| --- | --- |
| `GET /.well-known/aos/directory-key.json` | `{ "kid", "jwk" }`: the key that seals the answers below. Not sealed itself. |
| `GET /keys/{kid}.json` | A trust-store entry (see below) |
| `GET /organisations/{scheme}/{value}.json` | `{ "holder": {…}, "keys": [entry, …] }` |
| `GET /snapshot.json` | `{ "generatedAt", "keys": [entry, …] }`: the whole directory |
| `GET /log.json?after=<seq>` | `{ "size", "head", "entries": [ … ] }`: the public log, 500 entries at most |

Every answer except the directory key is a **JWS in general JSON serialization
with the payload attached** (RFC 7515, 7.2.1):

```json
{ "payload": "<base64url of the JSON payload>", "signatures": [{ "protected": "<base64url>", "signature": "<base64url>" }] }
```

with the protected header `{ "alg": "EdDSA", "typ": "aos-directory+jws", "kid": "<kid of the directory key>" }`.

A trust-store entry, as in `spec/trust.md` 5.4:

```json
{
  "kid": "…", "jwk": { … },
  "holder": { "name": "…", "country": "DZ", "identifiers": [ … ] },
  "source": "registry",
  "verification": "documents",
  "registeredAt": "…", "validFrom": "…", "validUntil": null,
  "revokedAt": null, "revocationReason": null,
  "holderClosedOn": null
}
```

Only keys that are `active`, `closed` or `revoked` are published; a key is never removed.

The log is a hash chain: entry *n* is
`{ "seq", "at", "kind", "kid", "holder": { "name", "identifiers" }, "detail", "previous", "hash" }`
where `kind` is `key-registered`, `key-closed`, `key-revoked`, `holder-validated` or `holder-closed`,
`previous` is the hash of entry *n* − 1 (`null` for the first) and `hash` is
`sha-256:<hex>` of the UTF-8 bytes of the entry serialised as JSON **without** its `hash` member,
members in the order written here. `head` is the hash of the last entry.

## Accounts

| | Body | Answer |
| --- | --- | --- |
| `POST /api/auth/signup` | `{ "organisation": { "name", "legalForm", "wilaya", "address", "website", "identifiers" }, "person": { "fullName", "role", "email", "phone" }, "password", "lang" }` | `201 {}`; an e-mail with a confirmation link `PUBLIC_URL/confirm?token=…` is sent. Errors: `invalid` with `field` (`organisation.name`, `organisation.identifiers`, `person.email`, `password`…), `email_taken`, `identifier_taken` (an organisation already holds this NIF or RC). |
| `POST /api/auth/confirm` | `{ "token" }` | `200 { "user", "organisation" }` and the session opens. `token_invalid`, `token_expired`. |
| `POST /api/auth/resend` | `{ "email" }` | `204` always |
| `POST /api/auth/login` | `{ "email", "password", "code" }` (`code` only when asked) | `200 { "user", "organisation" }`. `401 credentials`; `401 totp_required` when the account has two-factor and no code was given; `401 totp_invalid`; `403 email_unconfirmed`. A recovery code is accepted in `code`. |
| `POST /api/auth/logout` | | `204` |
| `GET /api/auth/me` | | `200 { "user", "organisation" }` or `401` |
| `POST /api/auth/forgot` | `{ "email" }` | `204` always; the link is `PUBLIC_URL/password?token=…` |
| `POST /api/auth/reset` | `{ "token", "password" }` | `204`; every session of the user is closed |
| `POST /api/account/password` | `{ "current", "next" }` | `204`; `credentials` |
| `POST /api/account/totp/start` | | `200 { "secret", "otpauthUrl" }` (RFC 6238, SHA-1, 6 digits, 30 s) |
| `POST /api/account/totp/confirm` | `{ "code" }` | `200 { "recoveryCodes": ["…", × 8] }`, shown once |
| `POST /api/account/totp/disable` | `{ "password", "code" }` | `204`; refused with `409 keys_need_totp` while the organisation has an active key |

A password has at least 10 characters. Passwords are hashed with Argon2id.
Sign-in, sign-up, forgot and resend are rate limited per address and per IP.
Confirmation links live 48 hours, reset links 1 hour, both usable once.

## The organisation of the signed-in user

| | Body | Answer |
| --- | --- | --- |
| `GET /api/organisation` | | `{ "organisation", "documents": [ … ], "steps": { "emailConfirmed", "profileComplete", "documentsProvided", "submitted", "validated", "totpEnabled", "hasActiveKey" } }` |
| `PUT /api/organisation` | The editable fields of an organisation | The organisation. Allowed while `incomplete` or `refused`; `409 locked` otherwise. |
| `POST /api/organisation/documents?kind=rc` | The file as the raw body, `Content-Type` of the file, `X-File-Name: <url-encoded name>` | `201` the document. PDF, PNG or JPEG, 5 MB at most (`too_large`, `invalid` with field `file`). Allowed while `incomplete` or `refused`. |
| `GET /api/organisation/documents/{id}/file` | | The file |
| `DELETE /api/organisation/documents/{id}` | | `204`; while `incomplete` or `refused` |
| `POST /api/organisation/submit` | | The organisation, now `in_review`. `409 incomplete` with `missing: ["identifiers", "documents"]` when the profile has no identifier or no document. |

## Keys of the signed-in user's organisation

All of these need a `validated` organisation (`409 not_validated`) and, to
change anything, two-factor enabled on the account (`409 totp_needed`).

| | Body | Answer |
| --- | --- | --- |
| `GET /api/keys` | | `[key, …]`, newest first |
| `POST /api/keys` | `{ "jwk", "label" }` | `201` the key, `pending_proof`, with its `challenge`. `invalid` field `jwk` when it is not a public Ed25519 or P-256 key or carries a private part (`d`); `409 key_exists` when the directory already holds this `kid`. |
| `POST /api/keys/{id}/prove` | `{ "proof" }` | The key, now `active`. `proof_invalid`, `challenge_expired` (a new challenge is then issued and returned in the error as `challenge`). |
| `POST /api/keys/{id}/close` | `{ "code" }` | The key, `closed` from now: it was replaced. Needs the current two-factor code (`totp_invalid`). |
| `POST /api/keys/{id}/revoke` | `{ "reason", "since", "code" }` | The key, `revoked`. `since` is optional, not in the future, and defaults to now: the moment from which the key must not be believed. |
| `DELETE /api/keys/{id}` | | `204`, only while `pending_proof` |

### Proof of possession

The challenge is a line of text:

```
aos-directory-proof:v1:<host of PUBLIC_URL>:<organisation id>:<kid>:<32 random bytes in base64url>:<expiry, RFC 3339>
```

It lives 30 minutes. The proof is a JWS in **compact** serialization whose
payload is exactly the challenge and whose protected header is
`{ "alg": "<EdDSA|ES256>", "typ": "aos-proof+jws", "kid": "<kid>" }`, signed with the
private key. The reference tool makes it: `aos prove --key key.json --challenge "<challenge>"`.

The server checks, in order: the header (`typ`, an allowed `alg` that is the one
of the deposited key, `kid`), that the payload is the stored challenge, that it
has not expired, then the signature with the deposited public key.

## Administration of the directory

| | Body | Answer |
| --- | --- | --- |
| `POST /api/admin/login` | `{ "email", "password", "code" }` | `200 { "admin": { "id", "name", "email", "totpEnabled" } }`; same codes as the user sign-in |
| `POST /api/admin/logout` | | `204` |
| `GET /api/admin/me` | | `200 { "admin" }` or `401` |
| `GET /api/admin/overview` | | `{ "counts": { "inReview", "validated", "refused", "closed", "incomplete", "keysActive", "keysRevoked" } }` |
| `GET /api/admin/organisations?status=in_review&q=` | | `[{ organisation, "contact": user, "documents": n, "keys": n }, …]` |
| `GET /api/admin/organisations/{id}` | | `{ "organisation", "contact": user, "documents": [ … ], "keys": [ … ], "journal": [ … ] }` |
| `GET /api/admin/documents/{id}/file` | | The file |
| `POST /api/admin/organisations/{id}/validate` | `{ "verification", "note" }` | The organisation, `validated`. `verification` is `declared`, `documents` or `in_person`. Only from `in_review`. |
| `POST /api/admin/organisations/{id}/refuse` | `{ "reason" }` | The organisation, `refused`; the reason is required and is sent to the organisation. Only from `in_review`. |
| `POST /api/admin/organisations/{id}/close` | `{ "closedOn", "note" }` | The organisation, `closed`: it ceased to exist. Its keys stay published, with `holderClosedOn`. Only from `validated`. |
| `GET /api/admin/journal?organisation=` | | The acts of the directory, newest first: `[{ "id", "at", "actor": { "kind", "name" }, "organisation": { "id", "name" }, "action", "detail" }]` |

Every act of an administrator and every act on a key is written to the journal.
The organisation receives an e-mail when it is validated, refused or closed, and
when a key is deposited, registered, closed or revoked on its account.

## Details fixed by the server

What the sections above left open, as `server/` implements it.

**Statuses of the errors**

| Code | Status | Where |
| --- | --- | --- |
| `csrf` | 403 | any changing request without `X-AOS: 1` |
| `invalid` | 400 | with `field`; `field` is `body` when the JSON itself is not the one expected (a member the server does not know is refused) |
| `email_taken`, `identifier_taken` | 409 | with `field`: `person.email`, `organisation.identifiers` at sign-up; `identifiers` on `PUT /api/organisation` and on submit; none on the administrator's validate |
| `token_invalid`, `token_expired` | 400 | confirm, reset |
| `credentials` | 401 at sign-in; **400** on `POST /api/account/password` and `…/totp/disable` (a wrong current password does not end the session) |
| `totp_required`, `totp_invalid` | 401 at sign-in |
| `totp_invalid` | **400** on `…/totp/confirm`, `…/totp/disable`, `…/keys/{id}/close` and `…/revoke` |
| `email_unconfirmed` | 403 | sign-in, only once the password is right |
| `locked`, `incomplete`, `not_validated`, `totp_needed`, `keys_need_totp`, `key_exists`, `conflict` | 409 | |
| `proof_invalid`, `challenge_expired` | 400 | `challenge_expired` carries `challenge` and `challengeExpiresAt` beside `code` |
| `too_large` | 413 | |
| `rate_limited` | 429 | also for too many codes of the second factor given inside a session |

`conflict` is also what an act out of order answers: validating an organisation
that is not `in_review`, closing a key that is not `active`, proving a key
already proved, removing a published key, starting the second factor when it is
enabled, a thirteenth document, a sixth key waiting for its proof.

**Organisation**

- `PUT /api/organisation` replaces the editable fields: send them all (`name`,
  `legalForm`, `wilaya`, `address`, `website`, `identifiers`). `name` is required.
- `website` and a `domain` identifier are kept as a bare host (`https://www.example.dz/x` becomes `example.dz`).
  The numbers are kept without spaces, in upper case.
- A file can be submitted when it has at least one identifier given by an authority
  (`dz:nif`, `dz:nis`, `dz:rc`, `dz:cnas-employer`; a `domain` alone is not enough) and one document.
  `steps.profileComplete` says the first, `steps.documentsProvided` the second.
- Two accounts may declare the same number while neither is published. The number is refused
  (`identifier_taken`) once another organisation holding it is `in_review`, `validated` or `closed`.
- A sign-up whose address was not confirmed within 48 hours is removed at the next sign-up: its address and numbers are free again.

**Keys**

- Several keys may be `active` at once. `close` is from `active` only; `revoke` is from `active` or `closed`.
- A deposit that was never proved does not reserve its key: `key_exists` is answered only for a key
  already published, or already deposited by the same organisation.
- `GET /api/keys` replaces the challenge of a deposited key when it has expired, so the challenge shown can always be signed.
- The proof must not carry `jwk` or `crit` in its header.
- A `closed` organisation gets `not_validated` on every route of the keys.

**Sessions**: a user's session lasts 7 days, an administrator's 12 hours. An administrator has no
route to set up a second factor: `server -admin-totp <e-mail>` does it from the command line.

**Administration**: `contact` is `null` for an organisation without a user. `GET /api/admin/organisations`
gives 200 organisations at most, those `in_review` first, the longest wait at the top. Reading a document
writes a line `document-read` in the journal. Actions of the journal: `signup`, `email-confirmed`,
`document-added`, `document-removed`, `document-read`, `organisation-submitted`, `organisation-validated`,
`organisation-refused`, `organisation-closed`, `key-deposited`, `key-registered`, `key-closed`, `key-revoked`,
`key-deleted`, `totp-enabled`, `totp-disabled`, `password-changed`, `password-reset`, `admin-signed-in`,
`admin-created-or-reset`.

**Protocol**: answers carry `Cache-Control: public, max-age=60`. An address that names nothing answers
`404` with a plain error, not sealed. In `/organisations/{scheme}/{value}.json` the value is URL-encoded
(a number of the registre du commerce holds a `/`: `16%2F00-0000001B23`).

**The log**: an entry is serialised compact (no whitespace), members in the order given above, text
written as it is (no `\u` escape for letters outside ASCII, nor for `<`, `>`, `&`); `at` is to the second;
`kid` is `null` for an entry about a holder; `detail` is always an object, its members in alphabetical
order (`{"algorithm":"EdDSA"}`, `{"reason":"compromised","since":"…"}`, `{"verification":"documents"}`,
`{"closedOn":"2027-02-28"}`, or `{}`). The published entry is those bytes with `,"hash":"sha-256:…"` added
before the closing brace: a verifier removes that member and hashes what is left.
