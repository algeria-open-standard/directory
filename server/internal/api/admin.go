package api

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"aosdirectory/internal/totp"
	"aosdirectory/internal/vault"
)

// The administration of the directory: the people who validate the accounts
// of the organisations. Their accounts are apart from those of the
// organisations, with their own sessions: neither opens the routes of the other.

type Admin struct {
	ID          int64  `json:"id"`
	Name        string `json:"name"`
	Email       string `json:"email"`
	TotpEnabled bool   `json:"totpEnabled"`

	passwordHash string
	totpSecret   []byte
	totpLastStep int64
}

const adminColumns = `id, name, email, password_hash, totp_secret, totp_enabled_at IS NOT NULL, totp_last_step`

func scanAdmin(row pgx.Row) (Admin, error) {
	var a Admin
	err := row.Scan(&a.ID, &a.Name, &a.Email, &a.passwordHash, &a.totpSecret, &a.TotpEnabled, &a.totpLastStep)
	return a, err
}

func (a Admin) actor() actor { return actor{kind: "admin", id: a.ID, name: a.Name} }

// admin opens a route to a signed-in administrator, and to nobody else.
func (s *Server) admin(next func(http.ResponseWriter, *http.Request, Admin)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		c, err := r.Cookie(adminCookie)
		if err != nil || c.Value == "" {
			fail(w, errUnauthorized)
			return
		}
		a, err := scanAdmin(s.Pool.QueryRow(r.Context(), `SELECT `+prefixed("a", adminColumns)+` FROM admin_sessions s JOIN admins a ON a.id = s.admin_id
			WHERE s.token_hash = $1 AND s.expires_at > $2`, tokenHash(c.Value), s.now()))
		if errors.Is(err, pgx.ErrNoRows) {
			err = errUnauthorized
		}
		if err != nil {
			fail(w, err)
			return
		}
		next(w, r, a)
	}
}

func (s *Server) adminLogin(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Email    string `json:"email"`
		Password string `json:"password"`
		Code     string `json:"code"`
	}
	if err := decode(w, r, &req); err != nil {
		fail(w, err)
		return
	}
	email := strings.ToLower(strings.TrimSpace(req.Email))
	now := s.now()
	ip := s.clientIP(r)
	if !s.limiter.allow("admin|"+ip+"|"+email, s.Limits.Login, 15*time.Minute, now) || !s.limiter.allow("admin-ip|"+ip, s.Limits.Login*5, 15*time.Minute, now) {
		fail(w, errRateLimited)
		return
	}
	ctx := r.Context()
	a, err := scanAdmin(s.Pool.QueryRow(ctx, `SELECT `+adminColumns+` FROM admins WHERE email = $1`, email))
	if errors.Is(err, pgx.ErrNoRows) {
		checkPassword(dummyHash, req.Password)
		fail(w, errCredentials)
		return
	}
	if err != nil {
		fail(w, err)
		return
	}
	if !checkPassword(a.passwordHash, req.Password) {
		fail(w, errCredentials)
		return
	}
	if a.TotpEnabled {
		if strings.TrimSpace(req.Code) == "" {
			fail(w, errTotpRequired)
			return
		}
		ok, err := s.secondFactor(ctx, s.Pool, "admins", a.ID, a.totpSecret, a.totpLastStep, req.Code, false)
		if err != nil {
			fail(w, err)
			return
		}
		if !ok {
			fail(w, errTotpInvalid)
			return
		}
	}
	if old, err := r.Cookie(adminCookie); err == nil && old.Value != "" {
		if _, err := s.Pool.Exec(ctx, `DELETE FROM admin_sessions WHERE token_hash = $1`, tokenHash(old.Value)); err != nil {
			fail(w, err)
			return
		}
	}
	token, err := randomToken()
	if err != nil {
		fail(w, err)
		return
	}
	err = pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `INSERT INTO admin_sessions (token_hash, admin_id, created_at, expires_at) VALUES ($1, $2, $3, $4)`, tokenHash(token), a.ID, now, now.Add(adminTTL)); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE admins SET last_login_at = $2 WHERE id = $1`, a.ID, now); err != nil {
			return err
		}
		return writeJournal(ctx, tx, a.actor(), 0, "", "admin-signed-in", nil)
	})
	if err != nil {
		fail(w, err)
		return
	}
	s.setCookie(w, adminCookie, token, adminTTL)
	writeJSON(w, http.StatusOK, map[string]any{"admin": a})
}

func (s *Server) adminLogout(w http.ResponseWriter, r *http.Request) {
	if c, err := r.Cookie(adminCookie); err == nil && c.Value != "" {
		if _, err := s.Pool.Exec(r.Context(), `DELETE FROM admin_sessions WHERE token_hash = $1`, tokenHash(c.Value)); err != nil {
			fail(w, err)
			return
		}
	}
	s.setCookie(w, adminCookie, "", 0)
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) adminMe(w http.ResponseWriter, r *http.Request, a Admin) {
	writeJSON(w, http.StatusOK, map[string]any{"admin": a})
}

func (s *Server) adminOverview(w http.ResponseWriter, r *http.Request, a Admin) {
	counts := map[string]int64{"inReview": 0, "validated": 0, "refused": 0, "closed": 0, "incomplete": 0, "keysActive": 0, "keysRevoked": 0}
	names := map[string]string{"in_review": "inReview", "validated": "validated", "refused": "refused", "closed": "closed", "incomplete": "incomplete"}
	ctx := r.Context()
	rows, err := s.Pool.Query(ctx, `SELECT status, count(*) FROM organisations GROUP BY status`)
	if err != nil {
		fail(w, err)
		return
	}
	for rows.Next() {
		var status string
		var n int64
		if err := rows.Scan(&status, &n); err != nil {
			rows.Close()
			fail(w, err)
			return
		}
		if name, ok := names[status]; ok {
			counts[name] = n
		}
	}
	rows.Close()
	var active, revoked int64
	if err := s.Pool.QueryRow(ctx, `SELECT count(*) FILTER (WHERE status = 'active'), count(*) FILTER (WHERE status = 'revoked') FROM keys`).Scan(&active, &revoked); err != nil {
		fail(w, err)
		return
	}
	counts["keysActive"], counts["keysRevoked"] = active, revoked
	writeJSON(w, http.StatusOK, map[string]any{"counts": counts})
}

var organisationStatuses = map[string]bool{"unconfirmed": true, "incomplete": true, "in_review": true, "validated": true, "refused": true, "closed": true}

// contactOf is the person who answers for an organisation: the user of its account.
func contactOf(ctx context.Context, q querier, organisation int64) (*User, error) {
	u, err := scanUser(q.QueryRow(ctx, `SELECT `+userColumns+` FROM users WHERE organisation_id = $1 ORDER BY id LIMIT 1`, organisation))
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	return &u, err
}

func (s *Server) adminOrganisations(w http.ResponseWriter, r *http.Request, a Admin) {
	ctx := r.Context()
	status := r.URL.Query().Get("status")
	q := strings.TrimSpace(r.URL.Query().Get("q"))
	if status != "" && !organisationStatuses[status] {
		fail(w, invalid("status", "unknown status"))
		return
	}
	sql := `SELECT ` + organisationColumns + ` FROM organisations o WHERE true`
	args := []any{}
	if status != "" {
		args = append(args, status)
		sql += ` AND o.status = $` + strconv.Itoa(len(args))
	}
	if q != "" {
		esc := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)
		args = append(args, `%`+esc.Replace(q)+`%`, esc.Replace(strings.ToUpper(strings.Join(strings.Fields(q), "")))+`%`)
		n := len(args)
		sql += ` AND (o.name ILIKE $` + strconv.Itoa(n-1) + ` OR EXISTS (SELECT 1 FROM organisation_identifiers i WHERE i.organisation_id = o.id AND upper(i.value) LIKE $` + strconv.Itoa(n) + `)
			OR EXISTS (SELECT 1 FROM users u WHERE u.organisation_id = o.id AND u.email ILIKE $` + strconv.Itoa(n-1) + `))`
	}
	// those that wait come first, the longest wait at the top
	sql += ` ORDER BY (o.status = 'in_review') DESC, o.submitted_at NULLS LAST, o.id DESC LIMIT 200`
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
	out := make([]map[string]any, 0, len(found))
	for _, o := range found {
		if o.Identifiers, err = identifiersOf(ctx, s.Pool, o.ID); err != nil {
			fail(w, err)
			return
		}
		contact, err := contactOf(ctx, s.Pool, o.ID)
		if err != nil {
			fail(w, err)
			return
		}
		var docs, keys int
		if err := s.Pool.QueryRow(ctx, `SELECT (SELECT count(*) FROM documents WHERE organisation_id = $1), (SELECT count(*) FROM keys WHERE organisation_id = $1 AND status <> 'pending_proof')`, o.ID).Scan(&docs, &keys); err != nil {
			fail(w, err)
			return
		}
		out = append(out, map[string]any{"organisation": o, "contact": contact, "documents": docs, "keys": keys})
	}
	writeJSON(w, http.StatusOK, out)
}

type journalEntry struct {
	ID    int64  `json:"id"`
	At    string `json:"at"`
	Actor struct {
		Kind string `json:"kind"`
		Name string `json:"name"`
	} `json:"actor"`
	Organisation *struct {
		ID   int64  `json:"id"`
		Name string `json:"name"`
	} `json:"organisation"`
	Action string          `json:"action"`
	Detail json.RawMessage `json:"detail"`
}

func (s *Server) journalOf(ctx context.Context, organisation int64, limit int) ([]journalEntry, error) {
	sql := `SELECT j.id, j.at, j.actor_kind, j.actor_name, j.organisation_id, COALESCE(NULLIF(j.organisation_name, ''), o.name, ''), j.action, j.detail
		FROM journal j LEFT JOIN organisations o ON o.id = j.organisation_id`
	args := []any{limit}
	if organisation != 0 {
		sql += ` WHERE j.organisation_id = $2`
		args = append(args, organisation)
	}
	rows, err := s.Pool.Query(ctx, sql+` ORDER BY j.id DESC LIMIT $1`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []journalEntry{}
	for rows.Next() {
		var e journalEntry
		var at time.Time
		var org *int64
		var name string
		var detail []byte
		if err := rows.Scan(&e.ID, &at, &e.Actor.Kind, &e.Actor.Name, &org, &name, &e.Action, &detail); err != nil {
			return nil, err
		}
		e.At, e.Detail = stamp(at), detail
		if org != nil {
			e.Organisation = &struct {
				ID   int64  `json:"id"`
				Name string `json:"name"`
			}{*org, name}
		}
		out = append(out, e)
	}
	return out, rows.Err()
}

func (s *Server) adminOrganisation(w http.ResponseWriter, r *http.Request, a Admin) {
	id, err := pathID(r)
	if err != nil {
		fail(w, err)
		return
	}
	ctx := r.Context()
	o, err := loadOrganisation(ctx, s.Pool, id, false)
	if err != nil {
		fail(w, err)
		return
	}
	contact, err := contactOf(ctx, s.Pool, id)
	if err != nil {
		fail(w, err)
		return
	}
	docs, err := documentsOf(ctx, s.Pool, id)
	if err != nil {
		fail(w, err)
		return
	}
	keys, err := keysOf(ctx, s.Pool, id)
	if err != nil {
		fail(w, err)
		return
	}
	for i := range keys {
		// a challenge is between the directory and the organisation: an administrator has no use for it
		keys[i].Challenge, keys[i].ChallengeExpiresAt = nil, nil
	}
	journal, err := s.journalOf(ctx, id, 100)
	if err != nil {
		fail(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"organisation": o, "contact": contact, "documents": docs, "keys": keys, "journal": journal})
}

func (s *Server) adminDocumentFile(w http.ResponseWriter, r *http.Request, a Admin) {
	id, err := pathID(r)
	if err != nil {
		fail(w, err)
		return
	}
	ctx := r.Context()
	d, org, err := documentOf(ctx, s.Pool, id)
	if err != nil {
		fail(w, err)
		return
	}
	// reading a supporting document is an act of the directory: it leaves a trace
	if err := writeJournal(ctx, s.Pool, a.actor(), org, "", "document-read", map[string]any{"kind": d.Kind}); err != nil {
		fail(w, err)
		return
	}
	s.serveDocument(ctx, w, org, d)
}

// decide runs an act of an administrator on an organisation: it must be in
// the status the act starts from, and the act, its entry in the public log
// and its line in the journal are written together.
func (s *Server) decide(ctx context.Context, id int64, from string, act func(tx pgx.Tx, o Organisation) error) (Organisation, *User, error) {
	var out Organisation
	var contact *User
	err := pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
		o, err := loadOrganisation(ctx, tx, id, true)
		if err != nil {
			return err
		}
		if o.Status != from {
			return fault(http.StatusConflict, "conflict", "the organisation is "+o.Status+": this is decided from "+from)
		}
		if err := act(tx, o); err != nil {
			return err
		}
		if out, err = loadOrganisation(ctx, tx, id, false); err != nil {
			return err
		}
		contact, err = contactOf(ctx, tx, id)
		return err
	})
	return out, contact, err
}

func (s *Server) adminValidate(w http.ResponseWriter, r *http.Request, a Admin) {
	var req struct {
		Verification string `json:"verification"`
		Note         string `json:"note"`
	}
	id, err := pathID(r)
	if err == nil {
		err = decode(w, r, &req)
	}
	if err != nil {
		fail(w, err)
		return
	}
	if req.Verification != "declared" && req.Verification != "documents" && req.Verification != "in_person" {
		fail(w, invalid("verification", "the verification is declared, documents or in_person"))
		return
	}
	note := strings.TrimSpace(req.Note)
	if len([]rune(note)) > 1000 {
		fail(w, invalid("note", "the note has 1000 characters at most"))
		return
	}
	ctx := r.Context()
	now := s.now()
	o, contact, err := s.decide(ctx, id, "in_review", func(tx pgx.Tx, o Organisation) error {
		held, err := identifierHeld(ctx, tx, o.ID, o.Identifiers)
		if err != nil {
			return err
		}
		if held {
			return fault(http.StatusConflict, "identifier_taken", "another organisation of the directory already holds one of these identifiers")
		}
		if _, err := tx.Exec(ctx, `UPDATE organisations SET status = 'validated', verification = $2, validated_at = $3, review_note = '' WHERE id = $1`, o.ID, req.Verification, now); err != nil {
			return err
		}
		if err := appendLog(ctx, tx, now, "holder-validated", nil, o, map[string]any{"verification": req.Verification}); err != nil {
			return err
		}
		return writeJournal(ctx, tx, a.actor(), o.ID, o.Name, "organisation-validated", map[string]any{"verification": req.Verification, "note": note})
	})
	if err != nil {
		fail(w, err)
		return
	}
	if contact != nil {
		s.send(contact.Email, contact.Lang, mailValidated, map[string]string{"organisation": o.Name, "link": s.PublicURL + "/account"})
	}
	writeJSON(w, http.StatusOK, o)
}

func (s *Server) adminRefuse(w http.ResponseWriter, r *http.Request, a Admin) {
	var req struct {
		Reason string `json:"reason"`
	}
	id, err := pathID(r)
	if err == nil {
		err = decode(w, r, &req)
	}
	if err != nil {
		fail(w, err)
		return
	}
	reason := strings.TrimSpace(req.Reason)
	if reason == "" || len([]rune(reason)) > 1000 {
		fail(w, invalid("reason", "say why, in 1000 characters at most: the organisation reads it"))
		return
	}
	ctx := r.Context()
	o, contact, err := s.decide(ctx, id, "in_review", func(tx pgx.Tx, o Organisation) error {
		if _, err := tx.Exec(ctx, `UPDATE organisations SET status = 'refused', review_note = $2 WHERE id = $1`, o.ID, reason); err != nil {
			return err
		}
		return writeJournal(ctx, tx, a.actor(), o.ID, o.Name, "organisation-refused", map[string]any{"reason": reason})
	})
	if err != nil {
		fail(w, err)
		return
	}
	if contact != nil {
		s.send(contact.Email, contact.Lang, mailRefused, map[string]string{"organisation": o.Name, "reason": reason, "link": s.PublicURL + "/account"})
	}
	writeJSON(w, http.StatusOK, o)
}

func (s *Server) adminClose(w http.ResponseWriter, r *http.Request, a Admin) {
	var req struct {
		ClosedOn string `json:"closedOn"`
		Note     string `json:"note"`
	}
	id, err := pathID(r)
	if err == nil {
		err = decode(w, r, &req)
	}
	if err != nil {
		fail(w, err)
		return
	}
	day, err := time.Parse("2006-01-02", strings.TrimSpace(req.ClosedOn))
	now := s.now()
	if err != nil || day.After(now) {
		fail(w, invalid("closedOn", "the day the organisation ceased, written YYYY-MM-DD, not in the future"))
		return
	}
	note := strings.TrimSpace(req.Note)
	if len([]rune(note)) > 1000 {
		fail(w, invalid("note", "the note has 1000 characters at most"))
		return
	}
	closedOn := day.Format("2006-01-02")
	ctx := r.Context()
	o, contact, err := s.decide(ctx, id, "validated", func(tx pgx.Tx, o Organisation) error {
		if _, err := tx.Exec(ctx, `UPDATE organisations SET status = 'closed', closed_on = $2 WHERE id = $1`, o.ID, day); err != nil {
			return err
		}
		// its keys stay published as they are: what was sealed before that day remains verifiable
		if err := appendLog(ctx, tx, now, "holder-closed", nil, o, map[string]any{"closedOn": closedOn}); err != nil {
			return err
		}
		return writeJournal(ctx, tx, a.actor(), o.ID, o.Name, "organisation-closed", map[string]any{"closedOn": closedOn, "note": note})
	})
	if err != nil {
		fail(w, err)
		return
	}
	if contact != nil {
		s.send(contact.Email, contact.Lang, mailClosed, map[string]string{"organisation": o.Name, "date": closedOn})
	}
	writeJSON(w, http.StatusOK, o)
}

func (s *Server) adminJournal(w http.ResponseWriter, r *http.Request, a Admin) {
	organisation, _ := strconv.ParseInt(r.URL.Query().Get("organisation"), 10, 64)
	out, err := s.journalOf(r.Context(), organisation, 300)
	if err != nil {
		fail(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

// ---- the administrators themselves: made from the command line ---------------------------

// CreateAdmin creates an administrator, or resets the password of one, and
// gives the password, which is shown once. Every session of that
// administrator is closed.
func CreateAdmin(ctx context.Context, pool *pgxpool.Pool, email string) (password string, err error) {
	email, ok := cleanEmail(email)
	if !ok {
		return "", errors.New("this is not an e-mail address")
	}
	if password, err = readablePassword(); err != nil {
		return "", err
	}
	hash, err := hashPassword(password)
	if err != nil {
		return "", err
	}
	name := email[:strings.Index(email, "@")]
	err = pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
		var id int64
		if err := tx.QueryRow(ctx, `INSERT INTO admins (name, email, password_hash) VALUES ($1, $2, $3)
			ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash RETURNING id`, name, email, hash).Scan(&id); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `DELETE FROM admin_sessions WHERE admin_id = $1`, id); err != nil {
			return err
		}
		return writeJournal(ctx, tx, system, 0, "", "admin-created-or-reset", map[string]any{"admin": id})
	})
	return password, err
}

// EnableAdminTotp gives an administrator a second factor and returns what an
// authenticator application reads, shown once.
func EnableAdminTotp(ctx context.Context, pool *pgxpool.Pool, v *vault.Vault, email string) (secret, link string, err error) {
	email, ok := cleanEmail(email)
	if !ok {
		return "", "", errors.New("this is not an e-mail address")
	}
	var id int64
	if err := pool.QueryRow(ctx, `SELECT id FROM admins WHERE email = $1`, email).Scan(&id); err != nil {
		return "", "", errors.New("there is no administrator of this address")
	}
	raw, err := totp.NewSecret()
	if err != nil {
		return "", "", err
	}
	sealed, err := v.Seal("totp:admins:"+itoa(id), raw)
	if err != nil {
		return "", "", err
	}
	if _, err := pool.Exec(ctx, `UPDATE admins SET totp_secret = $2, totp_enabled_at = now(), totp_last_step = 0 WHERE id = $1`, id, sealed); err != nil {
		return "", "", err
	}
	if _, err := pool.Exec(ctx, `DELETE FROM admin_sessions WHERE admin_id = $1`, id); err != nil {
		return "", "", err
	}
	return totp.Text(raw), totp.URL(raw, issuer+" (administration)", email), nil
}

// readablePassword is twenty letters and digits in groups of four: about a
// hundred random bits, typed without a mistake.
func readablePassword() (string, error) {
	const alphabet = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"
	raw := make([]byte, 20)
	if _, err := rand.Read(raw); err != nil {
		return "", err
	}
	var b strings.Builder
	for i, c := range raw {
		if i > 0 && i%4 == 0 {
			b.WriteByte('-')
		}
		// 256 is not a multiple of 56: the bias is under one bit over the whole password
		b.WriteByte(alphabet[int(c)%len(alphabet)])
	}
	return b.String(), nil
}
