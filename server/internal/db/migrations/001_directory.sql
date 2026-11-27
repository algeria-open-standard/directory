-- The directory of public keys: organisations and their users, the supporting
-- documents of an organisation, its keys, the administrators of the directory,
-- the journal of acts, and the public log.

CREATE TABLE organisations (
    id            BIGSERIAL PRIMARY KEY,
    name          TEXT        NOT NULL,
    legal_form    TEXT        NOT NULL DEFAULT '',
    country       TEXT        NOT NULL DEFAULT 'DZ',
    wilaya        TEXT        NOT NULL DEFAULT '',
    address       TEXT        NOT NULL DEFAULT '',
    website       TEXT        NOT NULL DEFAULT '',
    status        TEXT        NOT NULL DEFAULT 'unconfirmed'
                  CHECK (status IN ('unconfirmed', 'incomplete', 'in_review', 'validated', 'refused', 'closed')),
    -- how far the directory checked who the organisation is, once validated
    verification  TEXT        CHECK (verification IN ('declared', 'documents', 'in_person')),
    -- why it was refused, as written to the organisation
    review_note   TEXT        NOT NULL DEFAULT '',
    submitted_at  TIMESTAMPTZ,
    validated_at  TIMESTAMPTZ,
    closed_on     DATE,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- An identifier of an organisation: its NIF, its RC number… One of each scheme.
-- Two organisations may claim the same number while neither is validated: a
-- claim made first must not keep the real holder out. The directory refuses
-- the second one at submission and at validation.
CREATE TABLE organisation_identifiers (
    organisation_id BIGINT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
    scheme          TEXT   NOT NULL,
    value           TEXT   NOT NULL,
    PRIMARY KEY (organisation_id, scheme)
);
CREATE INDEX organisation_identifiers_value ON organisation_identifiers (scheme, value);

CREATE TABLE users (
    id                 BIGSERIAL PRIMARY KEY,
    organisation_id    BIGINT      NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
    full_name          TEXT        NOT NULL,
    role               TEXT        NOT NULL DEFAULT '',
    email              TEXT        NOT NULL UNIQUE,
    phone              TEXT        NOT NULL DEFAULT '',
    lang               TEXT        NOT NULL DEFAULT 'fr' CHECK (lang IN ('fr', 'ar')),
    password_hash      TEXT        NOT NULL,
    email_confirmed_at TIMESTAMPTZ,
    -- the secret of the second factor, encrypted with the key of the server; never in the clear
    totp_secret        BYTEA,
    -- a secret being set up: it becomes totp_secret when a first code proves it
    totp_pending       BYTEA,
    totp_enabled_at    TIMESTAMPTZ,
    -- the last time step a code was accepted for: a code is good once
    totp_last_step     BIGINT      NOT NULL DEFAULT 0,
    last_login_at      TIMESTAMPTZ,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE recovery_codes (
    user_id   BIGINT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    code_hash BYTEA  NOT NULL,
    used_at   TIMESTAMPTZ,
    PRIMARY KEY (user_id, code_hash)
);

-- Only the hash of a session token is kept.
CREATE TABLE sessions (
    token_hash BYTEA       PRIMARY KEY,
    user_id    BIGINT      NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL
);

-- The links sent by e-mail: confirmation of an address, reset of a password.
CREATE TABLE email_tokens (
    token_hash BYTEA       PRIMARY KEY,
    user_id    BIGINT      NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    kind       TEXT        NOT NULL CHECK (kind IN ('confirm', 'reset')),
    expires_at TIMESTAMPTZ NOT NULL,
    used_at    TIMESTAMPTZ
);

-- A supporting document. The file itself is encrypted on disk, not here.
CREATE TABLE documents (
    id              BIGSERIAL PRIMARY KEY,
    organisation_id BIGINT      NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
    kind            TEXT        NOT NULL CHECK (kind IN ('rc', 'nif', 'nis', 'statutes', 'mandate', 'other')),
    filename        TEXT        NOT NULL,
    media_type      TEXT        NOT NULL,
    size            INTEGER     NOT NULL,
    uploaded_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- A public key an organisation deposited. Never a private key.
CREATE TABLE keys (
    id                   BIGSERIAL PRIMARY KEY,
    organisation_id      BIGINT      NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
    kid                  TEXT        NOT NULL,
    jwk                  JSONB       NOT NULL,
    algorithm            TEXT        NOT NULL CHECK (algorithm IN ('EdDSA', 'ES256')),
    label                TEXT        NOT NULL DEFAULT '',
    status               TEXT        NOT NULL DEFAULT 'pending_proof'
                         CHECK (status IN ('pending_proof', 'active', 'closed', 'revoked')),
    challenge            TEXT,
    challenge_expires_at TIMESTAMPTZ,
    registered_at        TIMESTAMPTZ,
    valid_from           TIMESTAMPTZ,
    valid_until          TIMESTAMPTZ,
    revoked_at           TIMESTAMPTZ,
    revocation_reason    TEXT        CHECK (revocation_reason IN ('compromised', 'ceased', 'error')),
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (organisation_id, kid)
);
-- A key belongs to one holder once its possession is proved. A deposit that
-- was never proved does not keep the key from the one who really holds it.
CREATE UNIQUE INDEX keys_kid_proved ON keys (kid) WHERE status <> 'pending_proof';

CREATE TABLE admins (
    id              BIGSERIAL PRIMARY KEY,
    name            TEXT        NOT NULL DEFAULT '',
    email           TEXT        NOT NULL UNIQUE,
    password_hash   TEXT        NOT NULL,
    totp_secret     BYTEA,
    totp_enabled_at TIMESTAMPTZ,
    totp_last_step  BIGINT      NOT NULL DEFAULT 0,
    last_login_at   TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE admin_sessions (
    token_hash BYTEA       PRIMARY KEY,
    admin_id   BIGINT      NOT NULL REFERENCES admins (id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL
);

-- The journal of the acts of the directory: who did what, to which organisation.
-- The names are copied: an act stays readable after an account is gone.
CREATE TABLE journal (
    id                BIGSERIAL PRIMARY KEY,
    at                TIMESTAMPTZ NOT NULL DEFAULT now(),
    actor_kind        TEXT        NOT NULL CHECK (actor_kind IN ('admin', 'user', 'system')),
    actor_id          BIGINT,
    actor_name        TEXT        NOT NULL DEFAULT '',
    organisation_id   BIGINT,
    organisation_name TEXT        NOT NULL DEFAULT '',
    action            TEXT        NOT NULL,
    detail            JSONB       NOT NULL DEFAULT '{}'
);
CREATE INDEX journal_organisation ON journal (organisation_id, id DESC);

-- The public log: one entry for every act that changes what the directory
-- publishes, each one carrying the hash of the one before. `body` is the entry
-- as it was hashed, byte for byte.
CREATE TABLE public_log (
    seq      BIGINT      PRIMARY KEY,
    at       TIMESTAMPTZ NOT NULL,
    body     TEXT        NOT NULL,
    previous TEXT,
    hash     TEXT        NOT NULL UNIQUE
);
