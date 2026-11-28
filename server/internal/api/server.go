// Package api is the server of the directory, as API.md describes it: the
// public directory and its sealed answers, the accounts of the organisations,
// their keys, and the administration.
package api

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/crypto/argon2"

	"aosdirectory/internal/jose"
	"aosdirectory/internal/mail"
	"aosdirectory/internal/vault"
)

// Limits are how many attempts an address or a visitor may make.
type Limits struct {
	// Login: sign-in attempts per e-mail and visitor, per quarter of an hour.
	Login int
	// Signup: sign-ups per visitor, per hour.
	Signup int
	// Mail: e-mails asked for per address (confirmation, reset), per hour.
	Mail int
	// Witness: seals a key may ask the directory to witness, per hour. It is
	// published (API.md): the standard asks a directory to say its limit.
	Witness int
	// WitnessVisitor: requests to witness a visitor may send, per hour, whatever they hold.
	WitnessVisitor int
}

// DefaultLimits are those of a deployment.
var DefaultLimits = Limits{Login: 10, Signup: 5, Mail: 5, Witness: 120, WitnessVisitor: 600}

type Config struct {
	Pool   *pgxpool.Pool
	Vault  *vault.Vault
	Mail   mail.Sender
	Signer *jose.Signer
	// PublicURL is the address people see: it goes into e-mails and challenges.
	PublicURL string
	// WebDir is the built web application, served when the folder exists.
	WebDir string
	// TrustProxy: the server is behind a proxy that sets X-Forwarded-For.
	TrustProxy bool
	Limits     Limits
	// SyncMail sends an e-mail before the answer instead of after it: for tests.
	SyncMail bool
	// Now is the clock; tests move it.
	Now func() time.Time
}

type Server struct {
	Config
	host    string // of PublicURL, as written in challenges
	secure  bool   // cookies are Secure when PublicURL is https
	limiter *limiter
	handler http.Handler
}

func New(cfg Config) (*Server, error) {
	u, err := url.Parse(cfg.PublicURL)
	if err != nil || u.Host == "" {
		return nil, fmt.Errorf("PUBLIC_URL %q is not an address", cfg.PublicURL)
	}
	if cfg.Now == nil {
		cfg.Now = time.Now
	}
	if cfg.Limits == (Limits{}) {
		cfg.Limits = DefaultLimits
	}
	// a limit left unset is the one of a deployment
	if cfg.Limits.Witness <= 0 {
		cfg.Limits.Witness = DefaultLimits.Witness
	}
	if cfg.Limits.WitnessVisitor <= 0 {
		cfg.Limits.WitnessVisitor = DefaultLimits.WitnessVisitor
	}
	cfg.PublicURL = strings.TrimRight(cfg.PublicURL, "/")
	s := &Server{Config: cfg, host: u.Host, secure: u.Scheme == "https", limiter: newLimiter()}
	s.handler = s.routes()
	return s, nil
}

func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) { s.handler.ServeHTTP(w, r) }

func (s *Server) routes() http.Handler {
	mux := http.NewServeMux()

	// public
	mux.HandleFunc("GET /api/meta", s.meta)
	mux.HandleFunc("GET /api/directory/search", s.search)
	mux.HandleFunc("GET /api/directory/organisations/{id}", s.publicOrganisation)

	// the protocol of the directory: sealed, open to every origin
	mux.HandleFunc("GET /.well-known/aos/directory-key.json", s.open(s.directoryKey))
	mux.HandleFunc("GET /keys/{file}", s.open(s.protocolKey))
	mux.HandleFunc("GET /organisations/{scheme}/{file}", s.open(s.protocolOrganisation))
	mux.HandleFunc("GET /snapshot.json", s.open(s.protocolSnapshot))
	mux.HandleFunc("GET /log.json", s.open(s.protocolLog))
	// and the one address of the protocol that writes: a fingerprint in, a receipt out
	mux.HandleFunc("POST /witness", s.witness)
	mux.HandleFunc("OPTIONS /witness", s.witnessOptions)

	// accounts
	mux.HandleFunc("POST /api/auth/signup", s.signup)
	mux.HandleFunc("POST /api/auth/confirm", s.confirm)
	mux.HandleFunc("POST /api/auth/resend", s.resend)
	mux.HandleFunc("POST /api/auth/login", s.login)
	mux.HandleFunc("POST /api/auth/logout", s.logout)
	mux.HandleFunc("GET /api/auth/me", s.user(s.me))
	mux.HandleFunc("POST /api/auth/forgot", s.forgot)
	mux.HandleFunc("POST /api/auth/reset", s.reset)
	mux.HandleFunc("POST /api/account/password", s.user(s.changePassword))
	mux.HandleFunc("POST /api/account/totp/start", s.user(s.totpStart))
	mux.HandleFunc("POST /api/account/totp/confirm", s.user(s.totpConfirm))
	mux.HandleFunc("POST /api/account/totp/disable", s.user(s.totpDisable))

	// the organisation of the signed-in user
	mux.HandleFunc("GET /api/organisation", s.user(s.organisation))
	mux.HandleFunc("PUT /api/organisation", s.user(s.saveOrganisation))
	mux.HandleFunc("POST /api/organisation/documents", s.user(s.addDocument))
	mux.HandleFunc("GET /api/organisation/documents/{id}/file", s.user(s.documentFile))
	mux.HandleFunc("DELETE /api/organisation/documents/{id}", s.user(s.removeDocument))
	mux.HandleFunc("POST /api/organisation/submit", s.user(s.submit))

	// its keys
	mux.HandleFunc("GET /api/keys", s.user(s.listKeys))
	mux.HandleFunc("POST /api/keys", s.user(s.depositKey))
	mux.HandleFunc("POST /api/keys/{id}/prove", s.user(s.proveKey))
	mux.HandleFunc("POST /api/keys/{id}/close", s.user(s.closeKey))
	mux.HandleFunc("POST /api/keys/{id}/revoke", s.user(s.revokeKey))
	mux.HandleFunc("DELETE /api/keys/{id}", s.user(s.deleteKey))
	mux.HandleFunc("GET /api/keys/{id}/witnesses", s.user(s.keyWitnesses))

	// the administration of the directory
	mux.HandleFunc("POST /api/admin/login", s.adminLogin)
	mux.HandleFunc("POST /api/admin/logout", s.adminLogout)
	mux.HandleFunc("GET /api/admin/me", s.admin(s.adminMe))
	mux.HandleFunc("GET /api/admin/overview", s.admin(s.adminOverview))
	mux.HandleFunc("GET /api/admin/organisations", s.admin(s.adminOrganisations))
	mux.HandleFunc("GET /api/admin/organisations/{id}", s.admin(s.adminOrganisation))
	mux.HandleFunc("GET /api/admin/documents/{id}/file", s.admin(s.adminDocumentFile))
	mux.HandleFunc("POST /api/admin/organisations/{id}/validate", s.admin(s.adminValidate))
	mux.HandleFunc("POST /api/admin/organisations/{id}/refuse", s.admin(s.adminRefuse))
	mux.HandleFunc("POST /api/admin/organisations/{id}/close", s.admin(s.adminClose))
	mux.HandleFunc("GET /api/admin/journal", s.admin(s.adminJournal))

	// an address of the API that does not exist is said in JSON, not answered with the web application
	mux.HandleFunc("/api/", func(w http.ResponseWriter, r *http.Request) {
		writeError(w, http.StatusNotFound, "not_found", "no such address")
	})
	mux.HandleFunc("/", s.web)

	return s.guard(mux)
}

// guard is what every request goes through: the headers that keep a browser
// from misusing an answer, and the refusal of a changing request that does
// not come from the web application.
func (s *Server) guard(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("X-Frame-Options", "DENY")
		if s.secure {
			h.Set("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
		}
		if strings.HasPrefix(r.URL.Path, "/api/") {
			h.Set("Cache-Control", "no-store")
			// an answer of the API is data: it loads nothing and is framed nowhere
			h.Set("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'")
			// a form on another site cannot set a header: a changing request without it is not ours
			if r.Method != http.MethodGet && r.Method != http.MethodHead && r.Method != http.MethodOptions && r.Header.Get("X-AOS") != "1" {
				writeError(w, http.StatusForbidden, "csrf", "a request that changes something must carry the header X-AOS: 1")
				return
			}
		}
		next.ServeHTTP(w, r)
	})
}

// web serves the built web application, when there is one: its files, and its
// page for every other address, which the application routes itself.
func (s *Server) web(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		writeError(w, http.StatusNotFound, "not_found", "no such address")
		return
	}
	index := filepath.Join(s.WebDir, "index.html")
	if s.WebDir == "" {
		writeError(w, http.StatusNotFound, "not_found", "no such address")
		return
	}
	if _, err := os.Stat(index); err != nil {
		writeError(w, http.StatusNotFound, "not_found", "the web application is not built")
		return
	}
	clean := filepath.Join(s.WebDir, filepath.FromSlash(strings.TrimPrefix(pathClean(r.URL.Path), "/")))
	if info, err := os.Stat(clean); err == nil && !info.IsDir() && strings.HasPrefix(clean, filepath.Clean(s.WebDir)+string(filepath.Separator)) {
		if strings.HasPrefix(r.URL.Path, "/assets/") {
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		}
		http.ServeFile(w, r, clean)
		return
	}
	w.Header().Set("Cache-Control", "no-cache")
	http.ServeFile(w, r, index)
}

func pathClean(p string) string {
	if p == "" || p[0] != '/' {
		p = "/" + p
	}
	return filepath.ToSlash(filepath.Clean(filepath.FromSlash(p)))
}

// ---- answers -----------------------------------------------------------------------------

func writeJSON(w http.ResponseWriter, status int, v any) {
	raw, err := jose.Marshal(v)
	if err != nil {
		http.Error(w, `{"error":{"code":"internal","message":"the answer could not be written"}}`, http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_, _ = w.Write(raw)
}

// apiError is an error as the contract writes it. More carries the members a
// particular error adds (a field, a list of what is missing, a new challenge).
type apiError struct {
	Status  int
	Code    string
	Message string
	More    map[string]any
}

func (e *apiError) Error() string { return e.Code + ": " + e.Message }

func fault(status int, code, message string) *apiError {
	return &apiError{Status: status, Code: code, Message: message}
}

// invalid is a value of a form that cannot be taken, with the field it is in.
func invalid(field, message string) *apiError {
	return &apiError{Status: http.StatusBadRequest, Code: "invalid", Message: message, More: map[string]any{"field": field}}
}

func (e *apiError) with(name string, value any) *apiError {
	if e.More == nil {
		e.More = map[string]any{}
	}
	e.More[name] = value
	return e
}

var (
	errUnauthorized = fault(http.StatusUnauthorized, "unauthorized", "sign in first")
	errNotFound     = fault(http.StatusNotFound, "not_found", "there is no such thing")
	errRateLimited  = fault(http.StatusTooManyRequests, "rate_limited", "too many attempts: try again later")
)

func writeError(w http.ResponseWriter, status int, code, message string) {
	fail(w, fault(status, code, message))
}

// fail writes an error. One that is not of the contract is an internal fault:
// it is logged, and the visitor is told nothing of it.
func fail(w http.ResponseWriter, err error) {
	var e *apiError
	if !errors.As(err, &e) {
		log.Printf("internal error: %v", err)
		e = fault(http.StatusInternalServerError, "internal", "the server could not carry this out")
	}
	body := map[string]any{"code": e.Code, "message": e.Message}
	for k, v := range e.More {
		body[k] = v
	}
	writeJSON(w, e.Status, map[string]any{"error": body})
}

// decode reads the JSON body of a request into v. A member the server does not
// know is refused: a form that sends something unexpected is told so.
func decode(w http.ResponseWriter, r *http.Request, v any) error {
	r.Body = http.MaxBytesReader(w, r.Body, 64<<10)
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	if err := dec.Decode(v); err != nil {
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			return fault(http.StatusRequestEntityTooLarge, "too_large", "the request is too large")
		}
		return invalid("body", "the request is not the JSON expected")
	}
	if dec.More() {
		return invalid("body", "the request holds more than one JSON value")
	}
	return nil
}

// ---- passwords: Argon2id -----------------------------------------------------------------

const (
	minPassword = 10
	maxPassword = 200
	// the parameters OWASP gives for Argon2id: 19 MiB, two passes, one lane
	argonTime    = 2
	argonMemory  = 19 * 1024
	argonThreads = 1
)

func hashPassword(password string) (string, error) {
	salt := make([]byte, 16)
	if _, err := rand.Read(salt); err != nil {
		return "", err
	}
	key := argon2.IDKey([]byte(password), salt, argonTime, argonMemory, argonThreads, 32)
	enc := base64.RawStdEncoding
	return fmt.Sprintf("argon2id$v=19$m=%d,t=%d,p=%d$%s$%s", argonMemory, argonTime, argonThreads, enc.EncodeToString(salt), enc.EncodeToString(key)), nil
}

func checkPassword(hash, password string) bool {
	parts := strings.Split(hash, "$")
	if len(parts) != 5 || parts[0] != "argon2id" || parts[1] != "v=19" {
		return false
	}
	var memory, passes uint32
	var threads uint8
	if _, err := fmt.Sscanf(parts[2], "m=%d,t=%d,p=%d", &memory, &passes, &threads); err != nil || memory == 0 || passes == 0 || threads == 0 || memory > 1<<20 {
		return false
	}
	enc := base64.RawStdEncoding
	salt, err1 := enc.DecodeString(parts[3])
	want, err2 := enc.DecodeString(parts[4])
	if err1 != nil || err2 != nil || len(want) == 0 {
		return false
	}
	got := argon2.IDKey([]byte(password), salt, passes, memory, threads, uint32(len(want)))
	return subtle.ConstantTimeCompare(got, want) == 1
}

// dummyHash is checked when the e-mail is unknown, so that a sign-in attempt
// takes the same time whether or not the account exists.
var dummyHash, _ = hashPassword("aos-no-such-account")

func validPassword(p string) bool {
	n := len([]rune(p))
	return n >= minPassword && n <= maxPassword
}

// ---- tokens ------------------------------------------------------------------------------

// randomToken is 32 random bytes, as they travel in a link or a cookie.
func randomToken() (string, error) {
	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(raw), nil
}

// tokenHash is what the database keeps of a token: whoever reads the database
// cannot use what it finds there.
func tokenHash(token string) []byte {
	sum := sha256.Sum256([]byte(token))
	return sum[:]
}

// ---- who asks, and how often -------------------------------------------------------------

func (s *Server) clientIP(r *http.Request) string {
	if s.TrustProxy {
		// the last address of the list is the one our own proxy saw
		parts := strings.Split(r.Header.Get("X-Forwarded-For"), ",")
		if ip := strings.TrimSpace(parts[len(parts)-1]); net.ParseIP(ip) != nil {
			return ip
		}
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}

// limiter counts attempts in a sliding window, in memory: enough for one server.
type limiter struct {
	mu   sync.Mutex
	hits map[string][]time.Time
}

func newLimiter() *limiter { return &limiter{hits: map[string][]time.Time{}} }

// allow counts one attempt under a key and says whether it is within max per window.
func (l *limiter) allow(key string, max int, window time.Duration, now time.Time) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	recent := l.hits[key][:0]
	for _, t := range l.hits[key] {
		if now.Sub(t) < window {
			recent = append(recent, t)
		}
	}
	if len(recent) >= max {
		l.hits[key] = recent
		return false
	}
	l.hits[key] = append(recent, now)
	if len(l.hits) > 50_000 {
		// a flood of keys: forget those that are over
		for k, v := range l.hits {
			if len(v) == 0 || now.Sub(v[len(v)-1]) >= time.Hour {
				delete(l.hits, k)
			}
		}
	}
	return true
}

// ---- small helpers -----------------------------------------------------------------------

func (s *Server) now() time.Time { return s.Now().UTC() }

// stamp writes a moment as the contract does, to the second.
func stamp(t time.Time) string { return t.UTC().Format(time.RFC3339) }

func stampPtr(t *time.Time) *string {
	if t == nil {
		return nil
	}
	v := stamp(*t)
	return &v
}

// background is for what goes on after the answer is sent: an e-mail.
func background() (context.Context, context.CancelFunc) {
	return context.WithTimeout(context.Background(), 45*time.Second)
}
