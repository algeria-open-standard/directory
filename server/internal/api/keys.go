package api

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"aosdirectory/internal/jose"
)

// The keys of an organisation. It creates its keys itself and deposits the
// public half; the directory publishes a key once the organisation has proved
// that it holds the private half, and never sees that half.

const (
	challengeTTL = 30 * time.Minute
	maxPending   = 5
)

var (
	errNotValidated = fault(http.StatusConflict, "not_validated", "keys are for an organisation the directory has validated")
	errTotpNeeded   = fault(http.StatusConflict, "totp_needed", "enable the second factor on the account before touching a key")
)

// keyOwner checks what every route of the keys asks: an organisation that is
// validated and, to change anything, an account with the second factor.
func (s *Server) keyOwner(ctx context.Context, q querier, u User, changing bool) (Organisation, error) {
	org, err := loadOrganisation(ctx, q, u.organisation, changing)
	if err != nil {
		return org, err
	}
	if org.Status != "validated" {
		return org, errNotValidated
	}
	if changing && !u.TotpEnabled {
		return org, errTotpNeeded
	}
	return org, nil
}

func (s *Server) listKeys(w http.ResponseWriter, r *http.Request, u User) {
	ctx := r.Context()
	if _, err := s.keyOwner(ctx, s.Pool, u, false); err != nil {
		fail(w, err)
		return
	}
	// a challenge that ran out while nobody looked is replaced, so that the one shown can always be signed
	if u.TotpEnabled {
		if err := s.renewChallenges(ctx, u.organisation); err != nil {
			fail(w, err)
			return
		}
	}
	keys, err := keysOf(ctx, s.Pool, u.organisation)
	if err != nil {
		fail(w, err)
		return
	}
	writeJSON(w, http.StatusOK, keys)
}

// newChallenge writes the line an organisation must sign to prove it holds a
// key: it names the directory, the organisation and the key, so that a proof
// made for one cannot serve another, and it ends.
func (s *Server) newChallenge(organisation int64, kid string) (string, time.Time, error) {
	nonce, err := randomToken()
	if err != nil {
		return "", time.Time{}, err
	}
	expires := s.now().Add(challengeTTL).Truncate(time.Second)
	return strings.Join([]string{"aos-directory-proof", "v1", s.host, itoa(organisation), kid, nonce, stamp(expires)}, ":"), expires, nil
}

// renewChallenges gives a new challenge to the deposited keys whose challenge expired.
func (s *Server) renewChallenges(ctx context.Context, organisation int64) error {
	rows, err := s.Pool.Query(ctx, `SELECT id, kid FROM keys WHERE organisation_id = $1 AND status = 'pending_proof' AND challenge_expires_at <= $2`, organisation, s.now())
	if err != nil {
		return err
	}
	type stale struct {
		id  int64
		kid string
	}
	var list []stale
	for rows.Next() {
		var k stale
		if err := rows.Scan(&k.id, &k.kid); err != nil {
			rows.Close()
			return err
		}
		list = append(list, k)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	for _, k := range list {
		challenge, expires, err := s.newChallenge(organisation, k.kid)
		if err != nil {
			return err
		}
		if _, err := s.Pool.Exec(ctx, `UPDATE keys SET challenge = $2, challenge_expires_at = $3 WHERE id = $1 AND status = 'pending_proof'`, k.id, challenge, expires); err != nil {
			return err
		}
	}
	return nil
}

func (s *Server) depositKey(w http.ResponseWriter, r *http.Request, u User) {
	var req struct {
		JWK   json.RawMessage `json:"jwk"`
		Label string          `json:"label"`
	}
	if err := decode(w, r, &req); err != nil {
		fail(w, err)
		return
	}
	ctx := r.Context()
	org, err := s.keyOwner(ctx, s.Pool, u, true)
	if err != nil {
		fail(w, err)
		return
	}
	jwk, err := jose.ParsePublic(req.JWK)
	if errors.Is(err, jose.ErrPrivate) {
		fail(w, invalid("jwk", "this is a private key: deposit the public key only, and keep the private one to yourself"))
		return
	}
	if err != nil {
		fail(w, invalid("jwk", "a key is a public Ed25519 or P-256 key in JWK form: "+err.Error()))
		return
	}
	label := strings.Join(strings.Fields(req.Label), " ")
	if len([]rune(label)) > 80 || !plainText(label) {
		fail(w, invalid("label", "the label has 80 characters at most"))
		return
	}
	kid := jwk.Thumbprint()
	challenge, expires, err := s.newChallenge(org.ID, kid)
	if err != nil {
		fail(w, err)
		return
	}
	raw, _ := json.Marshal(jwk)
	var key Key
	err = pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
		// a key whose possession was proved belongs to its holder: nobody deposits it again
		var exists bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM keys WHERE kid = $1 AND (status <> 'pending_proof' OR organisation_id = $2))`, kid, org.ID).Scan(&exists); err != nil {
			return err
		}
		if exists {
			return fault(http.StatusConflict, "key_exists", "the directory already holds this key")
		}
		var pending int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM keys WHERE organisation_id = $1 AND status = 'pending_proof'`, org.ID).Scan(&pending); err != nil {
			return err
		}
		if pending >= maxPending {
			return fault(http.StatusConflict, "conflict", "prove or remove the keys already deposited before depositing another")
		}
		key, err = scanKey(tx.QueryRow(ctx, `INSERT INTO keys (organisation_id, kid, jwk, algorithm, label, challenge, challenge_expires_at, created_at)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING `+keyColumns, org.ID, kid, raw, jwk.Algorithm(), label, challenge, expires, s.now()))
		if err != nil {
			return err
		}
		return writeJournal(ctx, tx, actor{kind: "user", id: u.ID, name: u.FullName}, org.ID, org.Name, "key-deposited", map[string]any{"kid": kid})
	})
	if err != nil {
		fail(w, err)
		return
	}
	s.send(u.Email, u.Lang, mailKeyDeposited, map[string]string{"organisation": org.Name, "kid": kid})
	writeJSON(w, http.StatusCreated, key)
}

// ownKey reads a key of the user's organisation, locked for the transaction.
// A key of another organisation does not exist for this one.
func ownKey(ctx context.Context, tx pgx.Tx, u User, id int64) (Key, error) {
	k, err := scanKey(tx.QueryRow(ctx, `SELECT `+keyColumns+` FROM keys WHERE id = $1 AND organisation_id = $2 FOR UPDATE`, id, u.organisation))
	if errors.Is(err, pgx.ErrNoRows) {
		return k, errNotFound
	}
	return k, err
}

func (s *Server) proveKey(w http.ResponseWriter, r *http.Request, u User) {
	var req struct {
		Proof string `json:"proof"`
	}
	id, err := pathID(r)
	if err == nil {
		err = decode(w, r, &req)
	}
	if err != nil {
		fail(w, err)
		return
	}
	ctx := r.Context()
	var key Key
	var org Organisation
	// a challenge that expired is replaced, and the new one must outlive the refusal: it is written apart
	var renewed *apiError
	err = pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
		if org, err = s.keyOwner(ctx, tx, u, true); err != nil {
			return err
		}
		if key, err = ownKey(ctx, tx, u, id); err != nil {
			return err
		}
		if key.Status != "pending_proof" || key.Challenge == nil || key.challengeExpires == nil {
			return fault(http.StatusConflict, "conflict", "the possession of this key was already proved")
		}
		// the header and the payload are checked before the time: a proof of something else is refused as such
		proofErr := jose.CheckProof(req.Proof, key.JWK, *key.Challenge, !s.now().Before(*key.challengeExpires))
		if proofErr != nil && !errors.Is(proofErr, jose.ErrProofExpired) {
			return fault(http.StatusBadRequest, "proof_invalid", proofErr.Error())
		}
		if proofErr != nil {
			challenge, expires, err := s.newChallenge(org.ID, key.Kid)
			if err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, `UPDATE keys SET challenge = $2, challenge_expires_at = $3 WHERE id = $1`, key.ID, challenge, expires); err != nil {
				return err
			}
			renewed = fault(http.StatusBadRequest, "challenge_expired", "the challenge expired: sign the new one").with("challenge", challenge).with("challengeExpiresAt", stamp(expires))
			return nil
		}
		now := s.now()
		key, err = scanKey(tx.QueryRow(ctx, `UPDATE keys SET status = 'active', challenge = NULL, challenge_expires_at = NULL, registered_at = $2, valid_from = $2
			WHERE id = $1 RETURNING `+keyColumns, key.ID, now))
		if err != nil {
			var pg *pgconn.PgError
			if errors.As(err, &pg) && pg.Code == "23505" {
				return fault(http.StatusConflict, "key_exists", "the directory already holds this key")
			}
			return err
		}
		if err := appendLog(ctx, tx, now, "key-registered", &key.Kid, org, map[string]any{"algorithm": key.Algorithm}); err != nil {
			return err
		}
		return writeJournal(ctx, tx, actor{kind: "user", id: u.ID, name: u.FullName}, org.ID, org.Name, "key-registered", map[string]any{"kid": key.Kid})
	})
	if err == nil && renewed != nil {
		err = renewed
	}
	if err != nil {
		fail(w, err)
		return
	}
	s.send(u.Email, u.Lang, mailKeyActive, map[string]string{"organisation": org.Name, "kid": key.Kid, "link": s.PublicURL + "/account/keys"})
	writeJSON(w, http.StatusOK, key)
}

// withCode is what closing and revoking a key ask besides the session: the
// current code of the second factor, so that a session left open does not
// suffice to withdraw a key.
func (s *Server) withCode(ctx context.Context, tx pgx.Tx, u User, code string) error {
	if !s.codeAllowed(u.ID) {
		return errRateLimited
	}
	ok, err := s.secondFactor(ctx, tx, "users", u.ID, u.totpSecret, u.totpLastStep, code, false)
	if err != nil {
		return err
	}
	if !ok {
		return errCodeInvalid
	}
	return nil
}

func (s *Server) closeKey(w http.ResponseWriter, r *http.Request, u User) {
	var req struct {
		Code string `json:"code"`
	}
	id, err := pathID(r)
	if err == nil {
		err = decode(w, r, &req)
	}
	if err != nil {
		fail(w, err)
		return
	}
	ctx := r.Context()
	var key Key
	var org Organisation
	err = pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
		if org, err = s.keyOwner(ctx, tx, u, true); err != nil {
			return err
		}
		if key, err = ownKey(ctx, tx, u, id); err != nil {
			return err
		}
		if key.Status != "active" {
			return fault(http.StatusConflict, "conflict", "only a key in service can be closed")
		}
		if err := s.withCode(ctx, tx, u, req.Code); err != nil {
			return err
		}
		now := s.now()
		if key, err = scanKey(tx.QueryRow(ctx, `UPDATE keys SET status = 'closed', valid_until = $2 WHERE id = $1 RETURNING `+keyColumns, key.ID, now)); err != nil {
			return err
		}
		if err := appendLog(ctx, tx, now, "key-closed", &key.Kid, org, nil); err != nil {
			return err
		}
		return writeJournal(ctx, tx, actor{kind: "user", id: u.ID, name: u.FullName}, org.ID, org.Name, "key-closed", map[string]any{"kid": key.Kid})
	})
	if err != nil {
		fail(w, err)
		return
	}
	s.send(u.Email, u.Lang, mailKeyClosed, map[string]string{"organisation": org.Name, "kid": key.Kid})
	writeJSON(w, http.StatusOK, key)
}

var revocationReasons = map[string]bool{"compromised": true, "ceased": true, "error": true}

func (s *Server) revokeKey(w http.ResponseWriter, r *http.Request, u User) {
	var req struct {
		Reason string `json:"reason"`
		Since  string `json:"since"`
		Code   string `json:"code"`
	}
	id, err := pathID(r)
	if err == nil {
		err = decode(w, r, &req)
	}
	if err != nil {
		fail(w, err)
		return
	}
	if !revocationReasons[req.Reason] {
		fail(w, invalid("reason", "the reason is compromised, ceased or error"))
		return
	}
	now := s.now()
	since := now
	if strings.TrimSpace(req.Since) != "" {
		if since, err = time.Parse(time.RFC3339, strings.TrimSpace(req.Since)); err != nil {
			fail(w, invalid("since", "a moment is written like 2027-03-01T09:30:00Z"))
			return
		}
		if since.After(now) {
			fail(w, invalid("since", "a key cannot be revoked from a moment that has not come"))
			return
		}
	}
	since = since.UTC().Truncate(time.Second)
	ctx := r.Context()
	var key Key
	var org Organisation
	err = pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
		if org, err = s.keyOwner(ctx, tx, u, true); err != nil {
			return err
		}
		if key, err = ownKey(ctx, tx, u, id); err != nil {
			return err
		}
		if key.Status != "active" && key.Status != "closed" {
			return fault(http.StatusConflict, "conflict", "only a published key can be revoked")
		}
		if err := s.withCode(ctx, tx, u, req.Code); err != nil {
			return err
		}
		if key, err = scanKey(tx.QueryRow(ctx, `UPDATE keys SET status = 'revoked', revoked_at = $2, revocation_reason = $3 WHERE id = $1 RETURNING `+keyColumns, key.ID, since, req.Reason)); err != nil {
			return err
		}
		if err := appendLog(ctx, tx, now, "key-revoked", &key.Kid, org, map[string]any{"reason": req.Reason, "since": stamp(since)}); err != nil {
			return err
		}
		return writeJournal(ctx, tx, actor{kind: "user", id: u.ID, name: u.FullName}, org.ID, org.Name, "key-revoked", map[string]any{"kid": key.Kid, "reason": req.Reason, "since": stamp(since)})
	})
	if err != nil {
		fail(w, err)
		return
	}
	s.send(u.Email, u.Lang, mailKeyRevoked, map[string]string{"organisation": org.Name, "kid": key.Kid, "date": stamp(since)})
	writeJSON(w, http.StatusOK, key)
}

func (s *Server) deleteKey(w http.ResponseWriter, r *http.Request, u User) {
	id, err := pathID(r)
	if err != nil {
		fail(w, err)
		return
	}
	ctx := r.Context()
	err = pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
		org, err := s.keyOwner(ctx, tx, u, true)
		if err != nil {
			return err
		}
		key, err := ownKey(ctx, tx, u, id)
		if err != nil {
			return err
		}
		// a key that was published stays published: it can be closed or revoked, never removed
		if key.Status != "pending_proof" {
			return fault(http.StatusConflict, "conflict", "a published key is never removed: close it or revoke it")
		}
		if _, err := tx.Exec(ctx, `DELETE FROM keys WHERE id = $1`, key.ID); err != nil {
			return err
		}
		return writeJournal(ctx, tx, actor{kind: "user", id: u.ID, name: u.FullName}, org.ID, org.Name, "key-deleted", map[string]any{"kid": key.Kid})
	})
	if err != nil {
		fail(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
