package api

import (
	"context"
	"errors"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"aosdirectory/internal/jose"
)

// Witnessing a seal (spec/trust.md of the standard, 5.8). The holder of a
// published key sends the fingerprint of a seal it just made, in a request
// signed with that key. The directory writes the fingerprint in its public
// log with the time, and answers a receipt sealed with its own key. It never
// sees the file, and the public log does not say whose seal it is.

// maxWitnessBody is more than a request can weigh: two short JSON objects and a signature.
const maxWitnessBody = 8 << 10

// openWitness opens the address to every origin, as the standard asks, so
// that a tool that runs in a page can ask. An answer is never kept by a cache.
func openWitness(w http.ResponseWriter) {
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.Header().Set("Cache-Control", "no-store")
}

func (s *Server) witnessOptions(w http.ResponseWriter, r *http.Request) {
	openWitness(w)
	w.Header().Set("Access-Control-Allow-Methods", "POST, OPTIONS")
	w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
	w.WriteHeader(http.StatusNoContent)
}

// witnessKey is what the directory needs to know of the key a request names.
type witnessKey struct {
	id           int64
	jwk          jose.JWK
	status       string
	validUntil   *time.Time
	organisation int64
	holder       string
	holderStatus string
}

func (s *Server) witness(w http.ResponseWriter, r *http.Request) {
	openWitness(w)
	ctx := r.Context()
	// the clock is read when the request arrives: that is the time the receipt bears
	at := s.now().Truncate(time.Second)

	// a visitor that floods the address is stopped before anything is computed
	if !s.limiter.allow("witness-visitor:"+s.clientIP(r), s.Limits.WitnessVisitor, time.Hour, at) {
		fail(w, errRateLimited)
		return
	}
	raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxWitnessBody))
	if err != nil {
		fail(w, fault(http.StatusBadRequest, "invalid", "the body is not a request to witness a seal: a JWS in compact serialization is expected"))
		return
	}
	// 1. the shape
	req, err := jose.ReadWitnessRequest(string(raw))
	if err != nil {
		fail(w, fault(http.StatusBadRequest, "invalid", "the body is not a request to witness a seal: a compact JWS of type "+jose.TypWitnessRequest+" whose payload gives \"fingerprint\" and \"directory\", and nothing else"))
		return
	}
	// 2. a request is good for the directory it names alone
	if strings.ToLower(req.Directory) != strings.ToLower(s.host) {
		fail(w, fault(http.StatusBadRequest, "wrong_directory", "this request is for "+req.Directory+", and this directory is "+strings.ToLower(s.host)))
		return
	}
	// 3. the key the directory publishes under this identifier
	key, err := s.publishedKey(ctx, req.Kid)
	if errors.Is(err, pgx.ErrNoRows) {
		fail(w, fault(http.StatusNotFound, "unknown_key", "the directory publishes no key under this identifier"))
		return
	}
	if err != nil {
		fail(w, err)
		return
	}
	// 4. the signature, with that key
	if !req.SignedBy(key.jwk) {
		fail(w, fault(http.StatusForbidden, "signature_invalid", "the request does not bear the signature of the key it names"))
		return
	}
	// only now is the request known to come from the holder: it counts against the allowance of the key
	if !s.limiter.allow("witness-key:"+req.Kid, s.Limits.Witness, time.Hour, at) {
		fail(w, fault(http.StatusTooManyRequests, "rate_limited", "too many requests for this key: try again later"))
		return
	}
	// 5. only a key that is believed today gets a receipt
	if key.status != "active" || (key.validUntil != nil && !at.Before(*key.validUntil)) || key.holderStatus != "validated" {
		fail(w, fault(http.StatusForbidden, "key_not_active", "this key is no longer active: its seals are not witnessed any more"))
		return
	}

	var receipt string
	status := http.StatusCreated
	err = pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
		// one writer of the log at a time: two requests for the same seal cannot both be the first
		if err := lockLog(ctx, tx); err != nil {
			return err
		}
		// the key may have been closed or revoked while the request waited
		var still bool
		if err := tx.QueryRow(ctx, `SELECT k.status = 'active' AND (k.valid_until IS NULL OR k.valid_until > $2) AND o.status = 'validated'
			FROM keys k JOIN organisations o ON o.id = k.organisation_id WHERE k.id = $1`, key.id, at).Scan(&still); err != nil {
			return err
		}
		if !still {
			return fault(http.StatusForbidden, "key_not_active", "this key is no longer active: its seals are not witnessed any more")
		}
		// 6. witnessed once for a key: asked again, the first receipt, unchanged
		err := tx.QueryRow(ctx, `SELECT receipt FROM witnesses WHERE key_id = $1 AND fingerprint = $2`, key.id, req.Fingerprint).Scan(&receipt)
		if err == nil {
			status = http.StatusOK
			return nil
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		// 7. the entry of the log names neither the key nor its holder
		seq, hash, err := writeLog(ctx, tx, at, "seal-witnessed", nil, nil, map[string]any{"fingerprint": req.Fingerprint})
		if err != nil {
			return err
		}
		receipt, err = s.Signer.Receipt(jose.Receipt{Fingerprint: req.Fingerprint, Kid: req.Kid, WitnessedAt: stamp(at), Directory: strings.ToLower(s.host), Log: jose.ReceiptLog{Seq: seq, Hash: hash}})
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO witnesses (key_id, fingerprint, witnessed_at, log_seq, log_hash, receipt) VALUES ($1, $2, $3, $4, $5, $6)`,
			key.id, req.Fingerprint, at, seq, hash, receipt); err != nil {
			return err
		}
		return writeJournal(ctx, tx, system, key.organisation, key.holder, "seal-witnessed", map[string]any{"kid": req.Kid, "fingerprint": req.Fingerprint, "seq": seq})
	})
	if err != nil {
		fail(w, err)
		return
	}
	writeJSON(w, status, map[string]string{"receipt": receipt})
}

// publishedKey finds a key the directory publishes: one whose possession was
// proved, of an organisation it validated. pgx.ErrNoRows when there is none.
func (s *Server) publishedKey(ctx context.Context, kid string) (witnessKey, error) {
	var k witnessKey
	var raw []byte
	err := s.Pool.QueryRow(ctx, `SELECT k.id, k.jwk, k.status, k.valid_until, o.id, o.name, o.status
		FROM keys k JOIN organisations o ON o.id = k.organisation_id
		WHERE k.kid = $1 AND k.status <> 'pending_proof' AND o.status IN ('validated', 'closed')`, kid).Scan(&k.id, &raw, &k.status, &k.validUntil, &k.organisation, &k.holder, &k.holderStatus)
	if err != nil {
		return k, err
	}
	k.jwk, err = jose.ParsePublic(raw)
	return k, err
}

// ---- what a holder is shown of it --------------------------------------------------------

// Witnessed is a seal the directory witnessed for a key, as its holder sees it.
type Witnessed struct {
	Fingerprint string          `json:"fingerprint"`
	WitnessedAt string          `json:"witnessedAt"`
	Log         jose.ReceiptLog `json:"log"`
	Receipt     string          `json:"receipt"`
}

// keyWitnesses lists the seals witnessed for a key of the signed-in user's
// organisation: this is how a holder finds a seal it did not make. Nobody
// else is shown for which key a fingerprint was witnessed.
func (s *Server) keyWitnesses(w http.ResponseWriter, r *http.Request, u User) {
	ctx := r.Context()
	id, err := pathID(r)
	if err != nil {
		fail(w, err)
		return
	}
	if _, err := s.keyOwner(ctx, s.Pool, u, false); err != nil {
		fail(w, err)
		return
	}
	var total int64
	err = s.Pool.QueryRow(ctx, `SELECT (SELECT count(*) FROM witnesses w WHERE w.key_id = k.id) FROM keys k WHERE k.id = $1 AND k.organisation_id = $2`, id, u.organisation).Scan(&total)
	if errors.Is(err, pgx.ErrNoRows) {
		err = errNotFound
	}
	if err != nil {
		fail(w, err)
		return
	}
	rows, err := s.Pool.Query(ctx, `SELECT fingerprint, witnessed_at, log_seq, log_hash, receipt FROM witnesses WHERE key_id = $1 ORDER BY id DESC LIMIT 100`, id)
	if err != nil {
		fail(w, err)
		return
	}
	defer rows.Close()
	list := []Witnessed{}
	for rows.Next() {
		var one Witnessed
		var at time.Time
		if err := rows.Scan(&one.Fingerprint, &at, &one.Log.Seq, &one.Log.Hash, &one.Receipt); err != nil {
			fail(w, err)
			return
		}
		one.WitnessedAt = stamp(at)
		list = append(list, one)
	}
	if err := rows.Err(); err != nil {
		fail(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"total": total, "receipts": list})
}
