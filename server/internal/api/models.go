package api

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"aosdirectory/internal/jose"
)

// querier is the pool or a transaction: what reads and writes go through.
type querier interface {
	Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error)
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

// ---- identifiers -------------------------------------------------------------------------

type Identifier struct {
	Scheme string `json:"scheme"`
	Value  string `json:"value"`
}

// official are the numbers an authority gives an organisation; a domain is a
// way to reach it, not a proof of who it is.
var official = map[string]bool{"dz:nif": true, "dz:nis": true, "dz:rc": true, "dz:cnas-employer": true}

var (
	numberForm = regexp.MustCompile(`^[0-9A-Za-z./-]{1,40}$`)
	domainForm = regexp.MustCompile(`^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$`)
	wilayaForm = regexp.MustCompile(`^[0-9]{2}$`)
)

// cleanIdentifiers checks the identifiers of a form and writes them as the
// directory keeps them: without spaces, one of each scheme, in a fixed order.
func cleanIdentifiers(in []Identifier, field string) ([]Identifier, *apiError) {
	seen := map[string]bool{}
	out := make([]Identifier, 0, len(in))
	for _, id := range in {
		id.Scheme = strings.TrimSpace(id.Scheme)
		id.Value = strings.Join(strings.Fields(id.Value), "")
		if id.Value == "" {
			continue
		}
		switch {
		case id.Scheme == "domain":
			id.Value = cleanDomain(id.Value)
			if !domainForm.MatchString(id.Value) {
				return nil, invalid(field, "a domain is written like example.dz")
			}
		case official[id.Scheme]:
			if !numberForm.MatchString(id.Value) {
				return nil, invalid(field, "an identifier holds letters, digits, dots, slashes and dashes, 40 at most")
			}
			id.Value = strings.ToUpper(id.Value)
		default:
			return nil, invalid(field, "unknown scheme of identifier: "+id.Scheme)
		}
		if seen[id.Scheme] {
			return nil, invalid(field, "an organisation has one identifier of each scheme")
		}
		seen[id.Scheme] = true
		out = append(out, id)
	}
	sort.Slice(out, func(a, b int) bool { return out[a].Scheme < out[b].Scheme })
	return out, nil
}

func cleanDomain(v string) string {
	v = strings.ToLower(strings.TrimSpace(v))
	v = strings.TrimPrefix(strings.TrimPrefix(v, "https://"), "http://")
	if i := strings.IndexAny(v, "/?#"); i >= 0 {
		v = v[:i]
	}
	return strings.TrimPrefix(v, "www.")
}

// plainText says whether a text can be kept and published as it is: valid
// UTF-8, no control character, none of the two line separators that JSON
// writers do not all write the same way.
func plainText(s string) bool {
	if !utf8.ValidString(s) {
		return false
	}
	for _, r := range s {
		if r < 0x20 || r == 0x7f || r == 0x2028 || r == 0x2029 {
			return false
		}
	}
	return true
}

func hasOfficial(ids []Identifier) bool {
	for _, id := range ids {
		if official[id.Scheme] {
			return true
		}
	}
	return false
}

// ---- organisations -----------------------------------------------------------------------

type Organisation struct {
	ID           int64        `json:"id"`
	Name         string       `json:"name"`
	LegalForm    string       `json:"legalForm"`
	Country      string       `json:"country"`
	Wilaya       string       `json:"wilaya"`
	Address      string       `json:"address"`
	Website      string       `json:"website"`
	Identifiers  []Identifier `json:"identifiers"`
	Status       string       `json:"status"`
	Verification *string      `json:"verification"`
	ReviewNote   string       `json:"reviewNote"`
	SubmittedAt  *string      `json:"submittedAt"`
	ValidatedAt  *string      `json:"validatedAt"`
	ClosedOn     *string      `json:"closedOn"`
	CreatedAt    string       `json:"createdAt"`
}

const organisationColumns = `id, name, legal_form, country, wilaya, address, website, status, verification, review_note,
	submitted_at, validated_at, to_char(closed_on, 'YYYY-MM-DD'), created_at`

func scanOrganisation(row pgx.Row) (Organisation, error) {
	var o Organisation
	var submitted, validated *time.Time
	var created time.Time
	err := row.Scan(&o.ID, &o.Name, &o.LegalForm, &o.Country, &o.Wilaya, &o.Address, &o.Website, &o.Status, &o.Verification, &o.ReviewNote,
		&submitted, &validated, &o.ClosedOn, &created)
	o.SubmittedAt, o.ValidatedAt, o.CreatedAt = stampPtr(submitted), stampPtr(validated), stamp(created)
	return o, err
}

func identifiersOf(ctx context.Context, q querier, organisation int64) ([]Identifier, error) {
	rows, err := q.Query(ctx, `SELECT scheme, value FROM organisation_identifiers WHERE organisation_id = $1 ORDER BY scheme`, organisation)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Identifier{}
	for rows.Next() {
		var id Identifier
		if err := rows.Scan(&id.Scheme, &id.Value); err != nil {
			return nil, err
		}
		out = append(out, id)
	}
	return out, rows.Err()
}

// loadOrganisation reads an organisation; forUpdate locks it for the transaction.
func loadOrganisation(ctx context.Context, q querier, id int64, forUpdate bool) (Organisation, error) {
	sql := `SELECT ` + organisationColumns + ` FROM organisations WHERE id = $1`
	if forUpdate {
		sql += ` FOR UPDATE`
	}
	o, err := scanOrganisation(q.QueryRow(ctx, sql, id))
	if errors.Is(err, pgx.ErrNoRows) {
		return o, errNotFound
	}
	if err != nil {
		return o, err
	}
	o.Identifiers, err = identifiersOf(ctx, q, id)
	return o, err
}

// identifierHeld says whether another organisation the directory published,
// or is reviewing, already holds one of these official identifiers.
func identifierHeld(ctx context.Context, q querier, self int64, ids []Identifier) (bool, error) {
	for _, id := range ids {
		if !official[id.Scheme] {
			continue
		}
		var held bool
		err := q.QueryRow(ctx, `SELECT EXISTS (
			SELECT 1 FROM organisation_identifiers i JOIN organisations o ON o.id = i.organisation_id
			WHERE i.scheme = $1 AND i.value = $2 AND o.id <> $3 AND o.status IN ('in_review', 'validated', 'closed'))`,
			id.Scheme, id.Value, self).Scan(&held)
		if err != nil || held {
			return held, err
		}
	}
	return false, nil
}

func saveIdentifiers(ctx context.Context, q querier, organisation int64, ids []Identifier) error {
	if _, err := q.Exec(ctx, `DELETE FROM organisation_identifiers WHERE organisation_id = $1`, organisation); err != nil {
		return err
	}
	for _, id := range ids {
		if _, err := q.Exec(ctx, `INSERT INTO organisation_identifiers (organisation_id, scheme, value) VALUES ($1, $2, $3)`, organisation, id.Scheme, id.Value); err != nil {
			return err
		}
	}
	return nil
}

// ---- users -------------------------------------------------------------------------------

type User struct {
	ID             int64   `json:"id"`
	FullName       string  `json:"fullName"`
	Role           string  `json:"role"`
	Email          string  `json:"email"`
	Phone          string  `json:"phone"`
	Lang           string  `json:"lang"`
	EmailConfirmed bool    `json:"emailConfirmed"`
	TotpEnabled    bool    `json:"totpEnabled"`
	LastLoginAt    *string `json:"lastLoginAt"`

	organisation int64
	passwordHash string
	totpSecret   []byte
	totpPending  []byte
	totpLastStep int64
}

const userColumns = `id, organisation_id, full_name, role, email, phone, lang, password_hash, email_confirmed_at IS NOT NULL,
	totp_secret, totp_pending, totp_enabled_at IS NOT NULL, totp_last_step, last_login_at`

func scanUser(row pgx.Row) (User, error) {
	var u User
	var last *time.Time
	err := row.Scan(&u.ID, &u.organisation, &u.FullName, &u.Role, &u.Email, &u.Phone, &u.Lang, &u.passwordHash, &u.EmailConfirmed,
		&u.totpSecret, &u.totpPending, &u.TotpEnabled, &u.totpLastStep, &last)
	u.LastLoginAt = stampPtr(last)
	return u, err
}

// ---- documents ---------------------------------------------------------------------------

type Document struct {
	ID         int64  `json:"id"`
	Kind       string `json:"kind"`
	Filename   string `json:"filename"`
	MediaType  string `json:"mediaType"`
	Size       int    `json:"size"`
	UploadedAt string `json:"uploadedAt"`
}

func documentsOf(ctx context.Context, q querier, organisation int64) ([]Document, error) {
	rows, err := q.Query(ctx, `SELECT id, kind, filename, media_type, size, uploaded_at FROM documents WHERE organisation_id = $1 ORDER BY id`, organisation)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Document{}
	for rows.Next() {
		var d Document
		var at time.Time
		if err := rows.Scan(&d.ID, &d.Kind, &d.Filename, &d.MediaType, &d.Size, &at); err != nil {
			return nil, err
		}
		d.UploadedAt = stamp(at)
		out = append(out, d)
	}
	return out, rows.Err()
}

// documentName is where the file of a document is kept in the vault.
func documentName(organisation, id int64) string {
	return "documents/" + itoa(organisation) + "/" + itoa(id)
}

// ---- keys --------------------------------------------------------------------------------

type Key struct {
	ID                 int64    `json:"id"`
	Kid                string   `json:"kid"`
	JWK                jose.JWK `json:"jwk"`
	Algorithm          string   `json:"algorithm"`
	Label              string   `json:"label"`
	Status             string   `json:"status"`
	Challenge          *string  `json:"challenge"`
	ChallengeExpiresAt *string  `json:"challengeExpiresAt"`
	RegisteredAt       *string  `json:"registeredAt"`
	ValidFrom          *string  `json:"validFrom"`
	ValidUntil         *string  `json:"validUntil"`
	RevokedAt          *string  `json:"revokedAt"`
	RevocationReason   *string  `json:"revocationReason"`
	// how many seals the directory witnessed for this key, and when the last one
	Witnessed       int64   `json:"witnessed"`
	LastWitnessedAt *string `json:"lastWitnessedAt"`

	organisation     int64
	challengeExpires *time.Time
}

const keyColumns = `id, organisation_id, kid, jwk, algorithm, label, status, challenge, challenge_expires_at,
	registered_at, valid_from, valid_until, revoked_at, revocation_reason,
	(SELECT count(*) FROM witnesses w WHERE w.key_id = keys.id), (SELECT max(w.witnessed_at) FROM witnesses w WHERE w.key_id = keys.id)`

func scanKey(row pgx.Row) (Key, error) {
	var k Key
	var raw []byte
	var registered, from, until, revoked, witnessed *time.Time
	err := row.Scan(&k.ID, &k.organisation, &k.Kid, &raw, &k.Algorithm, &k.Label, &k.Status, &k.Challenge, &k.challengeExpires,
		&registered, &from, &until, &revoked, &k.RevocationReason, &k.Witnessed, &witnessed)
	if err != nil {
		return k, err
	}
	if err := json.Unmarshal(raw, &k.JWK); err != nil {
		return k, err
	}
	k.ChallengeExpiresAt, k.RegisteredAt, k.ValidFrom, k.ValidUntil, k.RevokedAt = stampPtr(k.challengeExpires), stampPtr(registered), stampPtr(from), stampPtr(until), stampPtr(revoked)
	k.LastWitnessedAt = stampPtr(witnessed)
	if k.Status != "pending_proof" {
		k.Challenge, k.ChallengeExpiresAt = nil, nil
	}
	return k, nil
}

func keysOf(ctx context.Context, q querier, organisation int64) ([]Key, error) {
	rows, err := q.Query(ctx, `SELECT `+keyColumns+` FROM keys WHERE organisation_id = $1 ORDER BY id DESC`, organisation)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Key{}
	for rows.Next() {
		k, err := scanKey(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, k)
	}
	return out, rows.Err()
}

// ---- the journal of acts -----------------------------------------------------------------

// actor is who does an act: an administrator, a user of an organisation, or the server.
type actor struct {
	kind string
	id   int64
	name string
}

var system = actor{kind: "system"}

func writeJournal(ctx context.Context, q querier, who actor, organisation int64, organisationName, action string, detail map[string]any) error {
	if detail == nil {
		detail = map[string]any{}
	}
	raw, err := json.Marshal(detail)
	if err != nil {
		return err
	}
	var id, org *int64
	if who.id != 0 {
		id = &who.id
	}
	if organisation != 0 {
		org = &organisation
	}
	_, err = q.Exec(ctx, `INSERT INTO journal (actor_kind, actor_id, actor_name, organisation_id, organisation_name, action, detail)
		VALUES ($1, $2, $3, $4, $5, $6, $7)`, who.kind, id, who.name, org, organisationName, action, raw)
	return err
}

// ---- the public log ----------------------------------------------------------------------

// logHolder is how the log names an organisation.
type logHolder struct {
	Name        string       `json:"name"`
	Identifiers []Identifier `json:"identifiers"`
}

// logEntry is an entry as it is hashed: these members, in this order, written
// compact. Its hash is added after them when it is published.
type logEntry struct {
	Seq      int64          `json:"seq"`
	At       string         `json:"at"`
	Kind     string         `json:"kind"`
	Kid      *string        `json:"kid"`
	Holder   *logHolder     `json:"holder"`
	Detail   map[string]any `json:"detail"`
	Previous *string        `json:"previous"`
}

func hashOf(body []byte) string {
	sum := sha256.Sum256(body)
	return "sha-256:" + hex.EncodeToString(sum[:])
}

// appendLog adds an entry to the public log, inside the transaction of the act
// it records: the act and its trace are written together or not at all. The
// table is locked so that two acts cannot take the same place in the chain.
func appendLog(ctx context.Context, tx pgx.Tx, at time.Time, kind string, kid *string, holder Organisation, detail map[string]any) error {
	_, _, err := writeLog(ctx, tx, at, kind, kid, &logHolder{Name: holder.Name, Identifiers: holder.Identifiers}, detail)
	return err
}

// lockLog keeps every other writer of the public log out until the
// transaction ends: what is read of the log after it cannot change under it.
func lockLog(ctx context.Context, tx pgx.Tx) error {
	_, err := tx.Exec(ctx, `LOCK TABLE public_log IN EXCLUSIVE MODE`)
	return err
}

// writeLog writes an entry and gives its rank and its hash. An entry that
// names nobody (a witnessed seal) has a null key and a null holder.
func writeLog(ctx context.Context, tx pgx.Tx, at time.Time, kind string, kid *string, holder *logHolder, detail map[string]any) (int64, string, error) {
	if err := lockLog(ctx, tx); err != nil {
		return 0, "", err
	}
	var seq int64
	var previous *string
	err := tx.QueryRow(ctx, `SELECT seq, hash FROM public_log ORDER BY seq DESC LIMIT 1`).Scan(&seq, &previous)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return 0, "", err
	}
	if detail == nil {
		detail = map[string]any{}
	}
	entry := logEntry{Seq: seq + 1, At: stamp(at), Kind: kind, Kid: kid, Holder: holder, Detail: detail, Previous: previous}
	body, err := jose.Marshal(entry)
	if err != nil {
		return 0, "", err
	}
	hash := hashOf(body)
	_, err = tx.Exec(ctx, `INSERT INTO public_log (seq, at, body, previous, hash) VALUES ($1, $2, $3, $4, $5)`, entry.Seq, at, string(body), previous, hash)
	return entry.Seq, hash, err
}

func itoa(n int64) string { return strconv.FormatInt(n, 10) }
