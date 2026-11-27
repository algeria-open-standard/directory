package api

import (
	"context"
	"crypto/rand"
	"encoding/base32"
	"errors"
	"net/http"
	netmail "net/mail"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"aosdirectory/internal/totp"
)

// The accounts of the organisations: sign-up with an address to confirm,
// sign-in with a second factor, a password that can be reset by e-mail.

const (
	userCookie  = "aos_session"
	adminCookie = "aos_admin"
	userTTL     = 7 * 24 * time.Hour
	adminTTL    = 12 * time.Hour
	confirmTTL  = 48 * time.Hour
	resetTTL    = time.Hour
)

func (s *Server) setCookie(w http.ResponseWriter, name, token string, ttl time.Duration) {
	c := &http.Cookie{Name: name, Value: token, Path: "/", HttpOnly: true, SameSite: http.SameSiteLaxMode, Secure: s.secure, MaxAge: int(ttl.Seconds())}
	if token == "" {
		c.MaxAge = -1
	}
	http.SetCookie(w, c)
}

// startSession signs a user in: a random token goes to the browser in an
// HttpOnly cookie, only its hash is kept. The session the browser came with,
// if any, is closed: a session is never carried over a sign-in.
func (s *Server) startSession(ctx context.Context, w http.ResponseWriter, r *http.Request, q querier, user int64) error {
	if old, err := r.Cookie(userCookie); err == nil && old.Value != "" {
		if _, err := q.Exec(ctx, `DELETE FROM sessions WHERE token_hash = $1`, tokenHash(old.Value)); err != nil {
			return err
		}
	}
	token, err := randomToken()
	if err != nil {
		return err
	}
	now := s.now()
	// what is over is swept: sessions that ended, links that expired a week ago
	if _, err := q.Exec(ctx, `DELETE FROM sessions WHERE user_id = $1 AND expires_at <= $2`, user, now); err != nil {
		return err
	}
	if _, err := q.Exec(ctx, `DELETE FROM email_tokens WHERE user_id = $1 AND expires_at <= $2`, user, now.Add(-7*24*time.Hour)); err != nil {
		return err
	}
	if _, err := q.Exec(ctx, `INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES ($1, $2, $3, $4)`, tokenHash(token), user, now, now.Add(userTTL)); err != nil {
		return err
	}
	if _, err := q.Exec(ctx, `UPDATE users SET last_login_at = $2 WHERE id = $1`, user, now); err != nil {
		return err
	}
	s.setCookie(w, userCookie, token, userTTL)
	return nil
}

// sessionUser finds the user of a request, or errUnauthorized.
func (s *Server) sessionUser(r *http.Request) (User, error) {
	c, err := r.Cookie(userCookie)
	if err != nil || c.Value == "" {
		return User{}, errUnauthorized
	}
	u, err := scanUser(s.Pool.QueryRow(r.Context(), `SELECT `+prefixed("u", userColumns)+` FROM sessions s JOIN users u ON u.id = s.user_id
		WHERE s.token_hash = $1 AND s.expires_at > $2`, tokenHash(c.Value), s.now()))
	if errors.Is(err, pgx.ErrNoRows) {
		return User{}, errUnauthorized
	}
	return u, err
}

// prefixed writes a list of columns with the alias of their table.
func prefixed(alias, columns string) string {
	parts := strings.Split(columns, ",")
	for i, p := range parts {
		p = strings.TrimSpace(p)
		parts[i] = alias + "." + p
	}
	return strings.Join(parts, ", ")
}

// user opens a route to a signed-in user of an organisation, and to nobody
// else: the session of an administrator does not open it.
func (s *Server) user(next func(http.ResponseWriter, *http.Request, User)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		u, err := s.sessionUser(r)
		if err != nil {
			fail(w, err)
			return
		}
		next(w, r, u)
	}
}

func (s *Server) account(ctx context.Context, u User) (map[string]any, error) {
	org, err := loadOrganisation(ctx, s.Pool, u.organisation, false)
	if err != nil {
		return nil, err
	}
	return map[string]any{"user": u, "organisation": org}, nil
}

// ---- sign-up -----------------------------------------------------------------------------

type organisationForm struct {
	Name        string       `json:"name"`
	LegalForm   string       `json:"legalForm"`
	Wilaya      string       `json:"wilaya"`
	Address     string       `json:"address"`
	Website     string       `json:"website"`
	Identifiers []Identifier `json:"identifiers"`
}

// clean checks the form of an organisation and writes it as it is kept.
// prefix is the path of the form in the request, for the field of an error.
func (f *organisationForm) clean(prefix string) *apiError {
	f.Name = strings.Join(strings.Fields(f.Name), " ")
	f.LegalForm = strings.TrimSpace(f.LegalForm)
	f.Wilaya = strings.TrimSpace(f.Wilaya)
	f.Address = strings.TrimSpace(f.Address)
	f.Website = cleanDomain(f.Website)
	switch {
	case len([]rune(f.Name)) < 2 || len([]rune(f.Name)) > 200 || !plainText(f.Name):
		return invalid(prefix+"name", "the name of the organisation has 2 to 200 characters")
	case len([]rune(f.LegalForm)) > 40 || !plainText(f.LegalForm):
		return invalid(prefix+"legalForm", "the legal form has 40 characters at most")
	case f.Wilaya != "" && !wilayaForm.MatchString(f.Wilaya):
		return invalid(prefix+"wilaya", "the wilaya is its number on two digits")
	case len([]rune(f.Address)) > 300 || !plainText(strings.ReplaceAll(f.Address, "\n", " ")):
		return invalid(prefix+"address", "the address has 300 characters at most")
	case f.Website != "" && !domainForm.MatchString(f.Website):
		return invalid(prefix+"website", "a website is written like example.dz")
	}
	ids, bad := cleanIdentifiers(f.Identifiers, prefix+"identifiers")
	if bad != nil {
		return bad
	}
	f.Identifiers = ids
	return nil
}

func cleanEmail(v string) (string, bool) {
	v = strings.ToLower(strings.TrimSpace(v))
	if len(v) > 254 || strings.ContainsAny(v, " \t\r\n<>\"") {
		return "", false
	}
	addr, err := netmail.ParseAddress(v)
	if err != nil || addr.Address != v || !strings.Contains(v[strings.LastIndex(v, "@")+1:], ".") {
		return "", false
	}
	return v, true
}

func (s *Server) signup(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Organisation organisationForm `json:"organisation"`
		Person       struct {
			FullName string `json:"fullName"`
			Role     string `json:"role"`
			Email    string `json:"email"`
			Phone    string `json:"phone"`
		} `json:"person"`
		Password string `json:"password"`
		Lang     string `json:"lang"`
	}
	if err := decode(w, r, &req); err != nil {
		fail(w, err)
		return
	}
	if !s.limiter.allow("signup|"+s.clientIP(r), s.Limits.Signup, time.Hour, s.now()) {
		fail(w, errRateLimited)
		return
	}
	if bad := req.Organisation.clean("organisation."); bad != nil {
		fail(w, bad)
		return
	}
	p := &req.Person
	p.FullName = strings.Join(strings.Fields(p.FullName), " ")
	p.Role, p.Phone = strings.TrimSpace(p.Role), strings.TrimSpace(p.Phone)
	email, ok := cleanEmail(p.Email)
	switch {
	case len([]rune(p.FullName)) < 2 || len([]rune(p.FullName)) > 120 || !plainText(p.FullName):
		fail(w, invalid("person.fullName", "the name of the person has 2 to 120 characters"))
		return
	case len([]rune(p.Role)) > 80 || !plainText(p.Role):
		fail(w, invalid("person.role", "the role has 80 characters at most"))
		return
	case !ok:
		fail(w, invalid("person.email", "this is not an e-mail address"))
		return
	case len(p.Phone) > 30 || !plainText(p.Phone):
		fail(w, invalid("person.phone", "the phone number has 30 characters at most"))
		return
	case !validPassword(req.Password):
		fail(w, invalid("password", "a password has at least 10 characters"))
		return
	}
	lang := req.Lang
	if lang != "ar" {
		lang = "en"
	}
	hash, err := hashPassword(req.Password)
	if err != nil {
		fail(w, err)
		return
	}
	token, err := randomToken()
	if err != nil {
		fail(w, err)
		return
	}
	ctx := r.Context()
	now := s.now()
	err = pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
		// a sign-up never confirmed frees its address and its identifiers once its link is dead
		if _, err := tx.Exec(ctx, `DELETE FROM organisations WHERE status = 'unconfirmed' AND created_at < $1`, now.Add(-confirmTTL)); err != nil {
			return err
		}
		var taken bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM users WHERE email = $1)`, email).Scan(&taken); err != nil {
			return err
		}
		if taken {
			return fault(http.StatusConflict, "email_taken", "an account already uses this address").with("field", "person.email")
		}
		held, err := identifierHeld(ctx, tx, 0, req.Organisation.Identifiers)
		if err != nil {
			return err
		}
		if held {
			return fault(http.StatusConflict, "identifier_taken", "an organisation of the directory already holds one of these identifiers").with("field", "organisation.identifiers")
		}
		var org, user int64
		o := req.Organisation
		if err := tx.QueryRow(ctx, `INSERT INTO organisations (name, legal_form, wilaya, address, website, created_at) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
			o.Name, o.LegalForm, o.Wilaya, o.Address, o.Website, now).Scan(&org); err != nil {
			return err
		}
		if err := saveIdentifiers(ctx, tx, org, o.Identifiers); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `INSERT INTO users (organisation_id, full_name, role, email, phone, lang, password_hash, created_at)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`, org, p.FullName, p.Role, email, p.Phone, lang, hash, now).Scan(&user); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO email_tokens (token_hash, user_id, kind, expires_at) VALUES ($1, $2, 'confirm', $3)`, tokenHash(token), user, now.Add(confirmTTL)); err != nil {
			return err
		}
		return writeJournal(ctx, tx, actor{kind: "user", id: user, name: p.FullName}, org, o.Name, "signup", nil)
	})
	if err != nil {
		fail(w, err)
		return
	}
	s.send(email, lang, mailConfirm, map[string]string{"link": s.PublicURL + "/confirm?token=" + token, "organisation": req.Organisation.Name})
	writeJSON(w, http.StatusCreated, map[string]any{})
}

// useToken takes a link of an e-mail: it must exist, be of the kind asked,
// never have been used, and not have expired. It is marked as used.
func (s *Server) useToken(ctx context.Context, tx pgx.Tx, token, kind string) (user int64, err error) {
	var expires time.Time
	var used *time.Time
	err = tx.QueryRow(ctx, `SELECT user_id, expires_at, used_at FROM email_tokens WHERE token_hash = $1 AND kind = $2 FOR UPDATE`, tokenHash(token), kind).Scan(&user, &expires, &used)
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && used != nil) {
		return 0, fault(http.StatusBadRequest, "token_invalid", "this link is not valid, or was already used")
	}
	if err != nil {
		return 0, err
	}
	if !s.now().Before(expires) {
		return 0, fault(http.StatusBadRequest, "token_expired", "this link has expired")
	}
	_, err = tx.Exec(ctx, `UPDATE email_tokens SET used_at = $2 WHERE token_hash = $1`, tokenHash(token), s.now())
	return user, err
}

func (s *Server) confirm(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Token string `json:"token"`
	}
	if err := decode(w, r, &req); err != nil {
		fail(w, err)
		return
	}
	ctx := r.Context()
	var u User
	err := pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
		id, err := s.useToken(ctx, tx, req.Token, "confirm")
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE users SET email_confirmed_at = COALESCE(email_confirmed_at, $2) WHERE id = $1`, id, s.now()); err != nil {
			return err
		}
		if u, err = scanUser(tx.QueryRow(ctx, `SELECT `+userColumns+` FROM users WHERE id = $1`, id)); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE organisations SET status = 'incomplete' WHERE id = $1 AND status = 'unconfirmed'`, u.organisation); err != nil {
			return err
		}
		if err := writeJournal(ctx, tx, actor{kind: "user", id: u.ID, name: u.FullName}, u.organisation, "", "email-confirmed", nil); err != nil {
			return err
		}
		return s.startSession(ctx, w, r, tx, id)
	})
	if err != nil {
		fail(w, err)
		return
	}
	out, err := s.account(ctx, u)
	if err != nil {
		fail(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

// mailAllowed counts an e-mail asked for an address, and for a visitor.
func (s *Server) mailAllowed(r *http.Request, email string) bool {
	now := s.now()
	return s.limiter.allow("mail|"+email, s.Limits.Mail, time.Hour, now) && s.limiter.allow("mail-ip|"+s.clientIP(r), s.Limits.Mail*4, time.Hour, now)
}

func (s *Server) resend(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Email string `json:"email"`
	}
	if err := decode(w, r, &req); err != nil {
		fail(w, err)
		return
	}
	email, ok := cleanEmail(req.Email)
	if ok && !s.mailAllowed(r, email) {
		fail(w, errRateLimited)
		return
	}
	// whatever the address, the answer is the same: nothing here says whether an account exists
	if ok {
		ctx := r.Context()
		u, err := scanUser(s.Pool.QueryRow(ctx, `SELECT `+userColumns+` FROM users WHERE email = $1`, email))
		if err == nil && !u.EmailConfirmed {
			if token, err := s.newToken(ctx, u.ID, "confirm", confirmTTL); err == nil {
				s.send(email, u.Lang, mailConfirm, map[string]string{"link": s.PublicURL + "/confirm?token=" + token})
			}
		}
	}
	w.WriteHeader(http.StatusNoContent)
}

// newToken makes a link of one kind for a user, and ends the earlier ones.
func (s *Server) newToken(ctx context.Context, user int64, kind string, ttl time.Duration) (string, error) {
	token, err := randomToken()
	if err != nil {
		return "", err
	}
	now := s.now()
	err = pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `UPDATE email_tokens SET used_at = $3 WHERE user_id = $1 AND kind = $2 AND used_at IS NULL`, user, kind, now); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, `INSERT INTO email_tokens (token_hash, user_id, kind, expires_at) VALUES ($1, $2, $3, $4)`, tokenHash(token), user, kind, now.Add(ttl))
		return err
	})
	return token, err
}

// ---- sign-in -----------------------------------------------------------------------------

// secondFactor checks the code of a user's second factor at this moment. A
// code of the authenticator is good once; a recovery code, when allowed, is
// good once too. The table is the one of the account: users or admins.
func (s *Server) secondFactor(ctx context.Context, q querier, table string, id int64, sealed []byte, lastStep int64, code string, recovery bool) (bool, error) {
	secret, err := s.Vault.Unseal("totp:"+table+":"+itoa(id), sealed)
	if err != nil {
		return false, err
	}
	if step, ok := totp.Check(secret, code, s.now(), lastStep); ok {
		_, err := q.Exec(ctx, `UPDATE `+table+` SET totp_last_step = $2 WHERE id = $1`, id, step)
		return err == nil, err
	}
	if !recovery || table != "users" {
		return false, nil
	}
	tag, err := q.Exec(ctx, `UPDATE recovery_codes SET used_at = $3 WHERE user_id = $1 AND code_hash = $2 AND used_at IS NULL`, id, tokenHash(normalRecovery(code)), s.now())
	return err == nil && tag.RowsAffected() == 1, err
}

func normalRecovery(code string) string {
	return strings.ToLower(strings.NewReplacer(" ", "", "-", "").Replace(strings.TrimSpace(code)))
}

func (s *Server) loginAllowed(r *http.Request, email string) bool {
	now := s.now()
	ip := s.clientIP(r)
	// per address and visitor, per visitor, and per address whoever asks: a password or a code is not guessed from many places at once
	return s.limiter.allow("login|"+ip+"|"+email, s.Limits.Login, 15*time.Minute, now) && s.limiter.allow("login-ip|"+ip, s.Limits.Login*5, 15*time.Minute, now) &&
		s.limiter.allow("login-address|"+email, s.Limits.Login*3, 15*time.Minute, now)
}

// codeAllowed counts a code of the second factor given inside a session: six
// digits are not guessed by whoever found a session open.
func (s *Server) codeAllowed(user int64) bool {
	return s.limiter.allow("code|"+itoa(user), s.Limits.Login, 15*time.Minute, s.now())
}

var (
	errCredentials  = fault(http.StatusUnauthorized, "credentials", "the address or the password is wrong")
	errTotpRequired = fault(http.StatusUnauthorized, "totp_required", "give the code of the second factor")
	errTotpInvalid  = fault(http.StatusUnauthorized, "totp_invalid", "this code is not the right one, or was already used")
)

func (s *Server) login(w http.ResponseWriter, r *http.Request) {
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
	if !s.loginAllowed(r, email) {
		fail(w, errRateLimited)
		return
	}
	ctx := r.Context()
	u, err := scanUser(s.Pool.QueryRow(ctx, `SELECT `+userColumns+` FROM users WHERE email = $1`, email))
	if errors.Is(err, pgx.ErrNoRows) {
		checkPassword(dummyHash, req.Password)
		fail(w, errCredentials)
		return
	}
	if err != nil {
		fail(w, err)
		return
	}
	if !checkPassword(u.passwordHash, req.Password) {
		fail(w, errCredentials)
		return
	}
	// from here on the visitor knows the password: what is said is said to the holder of the account
	if !u.EmailConfirmed {
		fail(w, fault(http.StatusForbidden, "email_unconfirmed", "confirm the address first: a link was sent to it"))
		return
	}
	if u.TotpEnabled {
		if strings.TrimSpace(req.Code) == "" {
			fail(w, errTotpRequired)
			return
		}
		ok, err := s.secondFactor(ctx, s.Pool, "users", u.ID, u.totpSecret, u.totpLastStep, req.Code, true)
		if err != nil {
			fail(w, err)
			return
		}
		if !ok {
			fail(w, errTotpInvalid)
			return
		}
	}
	if err := s.startSession(ctx, w, r, s.Pool, u.ID); err != nil {
		fail(w, err)
		return
	}
	now := stamp(s.now())
	u.LastLoginAt = &now
	out, err := s.account(ctx, u)
	if err != nil {
		fail(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) logout(w http.ResponseWriter, r *http.Request) {
	if c, err := r.Cookie(userCookie); err == nil && c.Value != "" {
		if _, err := s.Pool.Exec(r.Context(), `DELETE FROM sessions WHERE token_hash = $1`, tokenHash(c.Value)); err != nil {
			fail(w, err)
			return
		}
	}
	s.setCookie(w, userCookie, "", 0)
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) me(w http.ResponseWriter, r *http.Request, u User) {
	out, err := s.account(r.Context(), u)
	if err != nil {
		fail(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

// ---- a forgotten password ----------------------------------------------------------------

func (s *Server) forgot(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Email string `json:"email"`
	}
	if err := decode(w, r, &req); err != nil {
		fail(w, err)
		return
	}
	email, ok := cleanEmail(req.Email)
	if ok && !s.mailAllowed(r, email) {
		fail(w, errRateLimited)
		return
	}
	if ok {
		ctx := r.Context()
		u, err := scanUser(s.Pool.QueryRow(ctx, `SELECT `+userColumns+` FROM users WHERE email = $1`, email))
		if err == nil && u.EmailConfirmed {
			if token, err := s.newToken(ctx, u.ID, "reset", resetTTL); err == nil {
				s.send(email, u.Lang, mailReset, map[string]string{"link": s.PublicURL + "/password?token=" + token})
			}
		}
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) reset(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Token    string `json:"token"`
		Password string `json:"password"`
	}
	if err := decode(w, r, &req); err != nil {
		fail(w, err)
		return
	}
	if !validPassword(req.Password) {
		fail(w, invalid("password", "a password has at least 10 characters"))
		return
	}
	hash, err := hashPassword(req.Password)
	if err != nil {
		fail(w, err)
		return
	}
	ctx := r.Context()
	err = pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
		id, err := s.useToken(ctx, tx, req.Token, "reset")
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE users SET password_hash = $2 WHERE id = $1`, id, hash); err != nil {
			return err
		}
		// whoever held a session with the old password holds none now
		if _, err := tx.Exec(ctx, `DELETE FROM sessions WHERE user_id = $1`, id); err != nil {
			return err
		}
		var org int64
		var name string
		if err := tx.QueryRow(ctx, `SELECT organisation_id, full_name FROM users WHERE id = $1`, id).Scan(&org, &name); err != nil {
			return err
		}
		return writeJournal(ctx, tx, actor{kind: "user", id: id, name: name}, org, "", "password-reset", nil)
	})
	if err != nil {
		fail(w, err)
		return
	}
	s.setCookie(w, userCookie, "", 0)
	w.WriteHeader(http.StatusNoContent)
}

// ---- the account: password and second factor ---------------------------------------------

var errWrongPassword = fault(http.StatusBadRequest, "credentials", "the current password is wrong")

func (s *Server) changePassword(w http.ResponseWriter, r *http.Request, u User) {
	var req struct {
		Current string `json:"current"`
		Next    string `json:"next"`
	}
	if err := decode(w, r, &req); err != nil {
		fail(w, err)
		return
	}
	if !checkPassword(u.passwordHash, req.Current) {
		fail(w, errWrongPassword)
		return
	}
	if !validPassword(req.Next) {
		fail(w, invalid("next", "a password has at least 10 characters"))
		return
	}
	hash, err := hashPassword(req.Next)
	if err != nil {
		fail(w, err)
		return
	}
	ctx := r.Context()
	current, _ := r.Cookie(userCookie)
	err = pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `UPDATE users SET password_hash = $2 WHERE id = $1`, u.ID, hash); err != nil {
			return err
		}
		// the other sessions of the account are closed; this one goes on
		if _, err := tx.Exec(ctx, `DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2`, u.ID, tokenHash(current.Value)); err != nil {
			return err
		}
		return writeJournal(ctx, tx, actor{kind: "user", id: u.ID, name: u.FullName}, u.organisation, "", "password-changed", nil)
	})
	if err != nil {
		fail(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

const issuer = "Algeria Open Standard"

func (s *Server) totpStart(w http.ResponseWriter, r *http.Request, u User) {
	if u.TotpEnabled {
		fail(w, fault(http.StatusConflict, "conflict", "the second factor is already enabled"))
		return
	}
	secret, err := totp.NewSecret()
	if err != nil {
		fail(w, err)
		return
	}
	sealed, err := s.Vault.Seal("totp:users:"+itoa(u.ID), secret)
	if err != nil {
		fail(w, err)
		return
	}
	if _, err := s.Pool.Exec(r.Context(), `UPDATE users SET totp_pending = $2 WHERE id = $1`, u.ID, sealed); err != nil {
		fail(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"secret": totp.Text(secret), "otpauthUrl": totp.URL(secret, issuer, u.Email)})
}

var errCodeInvalid = fault(http.StatusBadRequest, "totp_invalid", "this code is not the right one, or was already used")

func (s *Server) totpConfirm(w http.ResponseWriter, r *http.Request, u User) {
	var req struct {
		Code string `json:"code"`
	}
	if err := decode(w, r, &req); err != nil {
		fail(w, err)
		return
	}
	if u.TotpEnabled || u.totpPending == nil {
		fail(w, fault(http.StatusConflict, "conflict", "start the set-up of the second factor first"))
		return
	}
	if !s.codeAllowed(u.ID) {
		fail(w, errRateLimited)
		return
	}
	secret, err := s.Vault.Unseal("totp:users:"+itoa(u.ID), u.totpPending)
	if err != nil {
		fail(w, err)
		return
	}
	step, ok := totp.Check(secret, req.Code, s.now(), 0)
	if !ok {
		fail(w, errCodeInvalid)
		return
	}
	codes := make([]string, 8)
	for i := range codes {
		if codes[i], err = recoveryCode(); err != nil {
			fail(w, err)
			return
		}
	}
	ctx := r.Context()
	err = pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `UPDATE users SET totp_secret = totp_pending, totp_pending = NULL, totp_enabled_at = $2, totp_last_step = $3 WHERE id = $1`, u.ID, s.now(), step); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `DELETE FROM recovery_codes WHERE user_id = $1`, u.ID); err != nil {
			return err
		}
		for _, code := range codes {
			if _, err := tx.Exec(ctx, `INSERT INTO recovery_codes (user_id, code_hash) VALUES ($1, $2)`, u.ID, tokenHash(normalRecovery(code))); err != nil {
				return err
			}
		}
		return writeJournal(ctx, tx, actor{kind: "user", id: u.ID, name: u.FullName}, u.organisation, "", "totp-enabled", nil)
	})
	if err != nil {
		fail(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"recoveryCodes": codes})
}

// recoveryCode is ten letters and digits, shown as two groups of five: fifty
// random bits, good once.
func recoveryCode() (string, error) {
	raw := make([]byte, 7)
	if _, err := rand.Read(raw); err != nil {
		return "", err
	}
	text := strings.ToLower(base32.StdEncoding.WithPadding(base32.NoPadding).EncodeToString(raw))[:10]
	return text[:5] + "-" + text[5:], nil
}

func (s *Server) totpDisable(w http.ResponseWriter, r *http.Request, u User) {
	var req struct {
		Password string `json:"password"`
		Code     string `json:"code"`
	}
	if err := decode(w, r, &req); err != nil {
		fail(w, err)
		return
	}
	if !u.TotpEnabled {
		fail(w, fault(http.StatusConflict, "conflict", "the second factor is not enabled"))
		return
	}
	if !s.codeAllowed(u.ID) {
		fail(w, errRateLimited)
		return
	}
	if !checkPassword(u.passwordHash, req.Password) {
		fail(w, errWrongPassword)
		return
	}
	ctx := r.Context()
	err := pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
		ok, err := s.secondFactor(ctx, tx, "users", u.ID, u.totpSecret, u.totpLastStep, req.Code, true)
		if err != nil {
			return err
		}
		if !ok {
			return errCodeInvalid
		}
		// a key in service is protected by the second factor: it goes first, or stays
		var active bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM keys WHERE organisation_id = $1 AND status = 'active')`, u.organisation).Scan(&active); err != nil {
			return err
		}
		if active {
			return fault(http.StatusConflict, "keys_need_totp", "the organisation has an active key: the second factor stays")
		}
		if _, err := tx.Exec(ctx, `UPDATE users SET totp_secret = NULL, totp_pending = NULL, totp_enabled_at = NULL, totp_last_step = 0 WHERE id = $1`, u.ID); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `DELETE FROM recovery_codes WHERE user_id = $1`, u.ID); err != nil {
			return err
		}
		return writeJournal(ctx, tx, actor{kind: "user", id: u.ID, name: u.FullName}, u.organisation, "", "totp-disabled", nil)
	})
	if err != nil {
		fail(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
