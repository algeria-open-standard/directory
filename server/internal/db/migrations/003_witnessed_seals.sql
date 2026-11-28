-- The seals the directory witnessed (spec/trust.md of the standard, 5.8): the
-- holder of a published key sent the fingerprint of a seal, the directory
-- wrote it in the public log and answered a receipt.
--
-- The public log says that a seal existed at a time, not whose it is. This
-- table is where the directory keeps for which key each fingerprint was
-- witnessed: it shows it to the holder of that key and to nobody else. The
-- receipt is kept as it was answered, so that asking again gives the same
-- characters.
CREATE TABLE witnesses (
    id           BIGSERIAL PRIMARY KEY,
    -- a key that witnessed a seal is never removed
    key_id       BIGINT      NOT NULL REFERENCES keys (id) ON DELETE RESTRICT,
    fingerprint  TEXT        NOT NULL CHECK (fingerprint ~ '^sha-256:[0-9a-f]{64}$'),
    witnessed_at TIMESTAMPTZ NOT NULL,
    log_seq      BIGINT      NOT NULL UNIQUE REFERENCES public_log (seq),
    log_hash     TEXT        NOT NULL,
    receipt      TEXT        NOT NULL,
    -- once for a key: the same fingerprint asked by another key is witnessed apart
    UNIQUE (key_id, fingerprint)
);
CREATE INDEX witnesses_key ON witnesses (key_id, id DESC);
