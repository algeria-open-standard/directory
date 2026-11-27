package api

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"aosdirectory/internal/jose"
)

// What everybody reads: the directory as a person browses it, and the
// protocol a verifier speaks. Only organisations the directory validated are
// shown, and only keys whose possession was proved; a key is never removed.

// ---- the directory, as a person browses it -----------------------------------------------

type PublicKey struct {
	Kid              string  `json:"kid"`
	Algorithm        string  `json:"algorithm"`
	Status           string  `json:"status"`
	ValidFrom        *string `json:"validFrom"`
	ValidUntil       *string `json:"validUntil"`
	RevokedAt        *string `json:"revokedAt"`
	RevocationReason *string `json:"revocationReason"`
}

type PublicOrganisation struct {
	ID           int64        `json:"id"`
	Name         string       `json:"name"`
	LegalForm    string       `json:"legalForm"`
	Country      string       `json:"country"`
	Wilaya       string       `json:"wilaya"`
	Website      string       `json:"website"`
	Identifiers  []Identifier `json:"identifiers"`
	Verification *string      `json:"verification"`
	ValidatedAt  *string      `json:"validatedAt"`
	ClosedOn     *string      `json:"closedOn"`
	Keys         []PublicKey  `json:"keys"`
}

func (s *Server) publicView(ctx context.Context, o Organisation) (PublicOrganisation, error) {
	out := PublicOrganisation{ID: o.ID, Name: o.Name, LegalForm: o.LegalForm, Country: o.Country, Wilaya: o.Wilaya, Website: o.Website,
		Identifiers: o.Identifiers, Verification: o.Verification, ValidatedAt: o.ValidatedAt, ClosedOn: o.ClosedOn, Keys: []PublicKey{}}
	rows, err := s.Pool.Query(ctx, `SELECT kid, algorithm, status, valid_from, valid_until, revoked_at, revocation_reason FROM keys
		WHERE organisation_id = $1 AND status <> 'pending_proof' ORDER BY registered_at DESC, id DESC`, o.ID)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var k PublicKey
		var from, until, revoked *time.Time
		if err := rows.Scan(&k.Kid, &k.Algorithm, &k.Status, &from, &until, &revoked, &k.RevocationReason); err != nil {
			return out, err
		}
		k.ValidFrom, k.ValidUntil, k.RevokedAt = stampPtr(from), stampPtr(until), stampPtr(revoked)
		out.Keys = append(out.Keys, k)
	}
	return out, rows.Err()
}

func (s *Server) meta(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	var organisations, keys, size int64
	var head *string
	err := s.Pool.QueryRow(ctx, `SELECT
		(SELECT count(*) FROM organisations WHERE status IN ('validated', 'closed')),
		(SELECT count(*) FROM keys k JOIN organisations o ON o.id = k.organisation_id WHERE k.status <> 'pending_proof' AND o.status IN ('validated', 'closed')),
		(SELECT count(*) FROM public_log),
		(SELECT hash FROM public_log ORDER BY seq DESC LIMIT 1)`).Scan(&organisations, &keys, &size, &head)
	if err != nil {
		fail(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"directoryKey": map[string]any{"kid": s.Signer.Kid, "jwk": s.Signer.Public},
		"counts":       map[string]int64{"organisations": organisations, "keys": keys},
		"log":          map[string]any{"size": size, "head": head},
	})
}

func (s *Server) search(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	q := strings.TrimSpace(r.URL.Query().Get("q"))
	if len(q) > 200 {
		q = q[:200]
	}
	sql := `SELECT ` + organisationColumns + ` FROM organisations o WHERE o.status IN ('validated', 'closed')`
	args := []any{}
	if q != "" {
		// a name holds the words; an identifier or a key is found by its beginning, written with or without spaces
		like := `%` + strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(q) + `%`
		compact := strings.ToUpper(strings.Join(strings.Fields(q), ""))
		sql += ` AND (o.name ILIKE $1
			OR EXISTS (SELECT 1 FROM organisation_identifiers i WHERE i.organisation_id = o.id AND upper(i.value) LIKE $2)
			OR EXISTS (SELECT 1 FROM keys k WHERE k.organisation_id = o.id AND k.status <> 'pending_proof' AND k.kid LIKE $3))`
		args = append(args, like, strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(compact)+`%`, strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(strings.Join(strings.Fields(q), ""))+`%`)
	}
	sql += ` ORDER BY o.validated_at DESC NULLS LAST, o.id DESC LIMIT 20`
	rows, err := s.Pool.Query(ctx, sql, args...)
	if err != nil {
		fail(w, err)
		return
	}
	var found []Organisation
	for rows.Next() {
		o, err := scanOrganisation(rows)
		if err != nil {
			rows.Close()
			fail(w, err)
			return
		}
		found = append(found, o)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		fail(w, err)
		return
	}
	out := make([]PublicOrganisation, 0, len(found))
	for _, o := range found {
		if o.Identifiers, err = identifiersOf(ctx, s.Pool, o.ID); err != nil {
			fail(w, err)
			return
		}
		view, err := s.publicView(ctx, o)
		if err != nil {
			fail(w, err)
			return
		}
		out = append(out, view)
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) publicOrganisation(w http.ResponseWriter, r *http.Request) {
	id, err := pathID(r)
	if err != nil {
		fail(w, err)
		return
	}
	o, err := loadOrganisation(r.Context(), s.Pool, id, false)
	// an organisation the directory did not validate does not exist for the public
	if err == nil && o.Status != "validated" && o.Status != "closed" {
		err = errNotFound
	}
	if err != nil {
		fail(w, err)
		return
	}
	view, err := s.publicView(r.Context(), o)
	if err != nil {
		fail(w, err)
		return
	}
	writeJSON(w, http.StatusOK, view)
}

// ---- the protocol of the directory -------------------------------------------------------

// open opens an address of the protocol to every origin: a verifier in a
// browser, on any site, may read it. Nothing here depends on who asks.
func (s *Server) open(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Cache-Control", "public, max-age=60")
		next(w, r)
	}
}

// sealed writes an answer of the protocol: its payload, sealed by the key of
// the directory. The bytes sealed are the bytes sent.
func (s *Server) sealed(w http.ResponseWriter, payload any) {
	raw, err := jose.Marshal(payload)
	if err != nil {
		fail(w, err)
		return
	}
	writeJSON(w, http.StatusOK, s.Signer.Seal(raw))
}

func (s *Server) directoryKey(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{"kid": s.Signer.Kid, "jwk": s.Signer.Public})
}

type Holder struct {
	Name        string       `json:"name"`
	Country     string       `json:"country"`
	Identifiers []Identifier `json:"identifiers"`
}

// Entry is a key as a verifier's trust store holds it (spec/trust.md, 5.4).
type Entry struct {
	Kid              string   `json:"kid"`
	JWK              jose.JWK `json:"jwk"`
	Holder           Holder   `json:"holder"`
	Source           string   `json:"source"`
	Verification     *string  `json:"verification"`
	RegisteredAt     *string  `json:"registeredAt"`
	ValidFrom        *string  `json:"validFrom"`
	ValidUntil       *string  `json:"validUntil"`
	RevokedAt        *string  `json:"revokedAt"`
	RevocationReason *string  `json:"revocationReason"`
	HolderClosedOn   *string  `json:"holderClosedOn"`
}

// entries reads published keys with their holders. where narrows them.
func (s *Server) entries(ctx context.Context, where string, args ...any) ([]Entry, error) {
	rows, err := s.Pool.Query(ctx, `SELECT k.kid, k.jwk, o.id, o.name, o.country, o.verification, k.registered_at, k.valid_from, k.valid_until,
		k.revoked_at, k.revocation_reason, to_char(o.closed_on, 'YYYY-MM-DD')
		FROM keys k JOIN organisations o ON o.id = k.organisation_id
		WHERE k.status <> 'pending_proof' AND o.status IN ('validated', 'closed')`+where+` ORDER BY k.registered_at, k.id`, args...)
	if err != nil {
		return nil, err
	}
	type row struct {
		Entry
		org int64
	}
	var list []row
	for rows.Next() {
		var e row
		var raw []byte
		var registered, from, until, revoked *time.Time
		if err := rows.Scan(&e.Kid, &raw, &e.org, &e.Holder.Name, &e.Holder.Country, &e.Verification, &registered, &from, &until, &revoked, &e.RevocationReason, &e.HolderClosedOn); err != nil {
			rows.Close()
			return nil, err
		}
		if err := json.Unmarshal(raw, &e.JWK); err != nil {
			rows.Close()
			return nil, err
		}
		e.Source = "registry"
		e.RegisteredAt, e.ValidFrom, e.ValidUntil, e.RevokedAt = stampPtr(registered), stampPtr(from), stampPtr(until), stampPtr(revoked)
		list = append(list, e)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	out := make([]Entry, 0, len(list))
	holders := map[int64][]Identifier{}
	for _, e := range list {
		ids, ok := holders[e.org]
		if !ok {
			if ids, err = identifiersOf(ctx, s.Pool, e.org); err != nil {
				return nil, err
			}
			holders[e.org] = ids
		}
		e.Holder.Identifiers = ids
		out = append(out, e.Entry)
	}
	return out, nil
}

// jsonName takes the last part of an address of the protocol, which ends with ".json".
func jsonName(r *http.Request) (string, bool) {
	return strings.CutSuffix(r.PathValue("file"), ".json")
}

func (s *Server) protocolKey(w http.ResponseWriter, r *http.Request) {
	kid, ok := jsonName(r)
	if !ok || kid == "" {
		fail(w, errNotFound)
		return
	}
	found, err := s.entries(r.Context(), ` AND k.kid = $1`, kid)
	if err == nil && len(found) == 0 {
		err = errNotFound
	}
	if err != nil {
		fail(w, err)
		return
	}
	s.sealed(w, found[0])
}

func (s *Server) protocolOrganisation(w http.ResponseWriter, r *http.Request) {
	value, ok := jsonName(r)
	ids, bad := cleanIdentifiers([]Identifier{{Scheme: r.PathValue("scheme"), Value: value}}, "")
	if !ok || bad != nil || len(ids) != 1 {
		fail(w, errNotFound)
		return
	}
	ctx := r.Context()
	var org int64
	err := s.Pool.QueryRow(ctx, `SELECT o.id FROM organisation_identifiers i JOIN organisations o ON o.id = i.organisation_id
		WHERE i.scheme = $1 AND i.value = $2 AND o.status IN ('validated', 'closed') ORDER BY o.validated_at LIMIT 1`, ids[0].Scheme, ids[0].Value).Scan(&org)
	if errors.Is(err, pgx.ErrNoRows) {
		err = errNotFound
	}
	if err != nil {
		fail(w, err)
		return
	}
	o, err := loadOrganisation(ctx, s.Pool, org, false)
	if err != nil {
		fail(w, err)
		return
	}
	found, err := s.entries(ctx, ` AND o.id = $1`, org)
	if err != nil {
		fail(w, err)
		return
	}
	s.sealed(w, map[string]any{"holder": Holder{Name: o.Name, Country: o.Country, Identifiers: o.Identifiers}, "keys": found})
}

func (s *Server) protocolSnapshot(w http.ResponseWriter, r *http.Request) {
	found, err := s.entries(r.Context(), ``)
	if err != nil {
		fail(w, err)
		return
	}
	s.sealed(w, map[string]any{"generatedAt": stamp(s.now()), "keys": found})
}

func (s *Server) protocolLog(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	after, _ := strconv.ParseInt(r.URL.Query().Get("after"), 10, 64)
	if after < 0 {
		after = 0
	}
	var size int64
	var head *string
	if err := s.Pool.QueryRow(ctx, `SELECT (SELECT count(*) FROM public_log), (SELECT hash FROM public_log ORDER BY seq DESC LIMIT 1)`).Scan(&size, &head); err != nil {
		fail(w, err)
		return
	}
	rows, err := s.Pool.Query(ctx, `SELECT body, hash FROM public_log WHERE seq > $1 ORDER BY seq LIMIT 500`, after)
	if err != nil {
		fail(w, err)
		return
	}
	defer rows.Close()
	entries := []json.RawMessage{}
	for rows.Next() {
		var body, hash string
		if err := rows.Scan(&body, &hash); err != nil {
			fail(w, err)
			return
		}
		// the entry as it was hashed, with its hash added after its last member
		entries = append(entries, json.RawMessage(body[:len(body)-1]+`,"hash":"`+hash+`"}`))
	}
	if err := rows.Err(); err != nil {
		fail(w, err)
		return
	}
	s.sealed(w, map[string]any{"size": size, "head": head, "entries": entries})
}
