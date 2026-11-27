package api

import (
	"bytes"
	"context"
	"crypto/ecdsa"
	"crypto/ed25519"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base32"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"aosdirectory/internal/db"
	"aosdirectory/internal/jose"
	"aosdirectory/internal/mail"
	"aosdirectory/internal/totp"
	"aosdirectory/internal/vault"
)

// The tests run the whole server against a scratch database, which they empty
// first: TEST_DATABASE_URL, or the database aos_directory_test of the machine.

const defaultTestDB = "postgres://payroll:payroll@127.0.0.1:5440/aos_directory_test?sslmode=disable"

// mailbox keeps the e-mails the server sends.
type mailbox struct {
	mu   sync.Mutex
	sent []mail.Message
}

func (m *mailbox) Send(_ context.Context, msg mail.Message) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.sent = append(m.sent, msg)
	return nil
}

// last waits for the latest e-mail to an address whose text holds some words.
func (m *mailbox) last(t *testing.T, to, holds string) mail.Message {
	t.Helper()
	deadline := time.Now().Add(3 * time.Second)
	for {
		m.mu.Lock()
		for i := len(m.sent) - 1; i >= 0; i-- {
			if m.sent[i].To == to && strings.Contains(m.sent[i].Text, holds) {
				msg := m.sent[i]
				m.mu.Unlock()
				return msg
			}
		}
		m.mu.Unlock()
		if time.Now().After(deadline) {
			t.Fatalf("no e-mail to %s holding %q", to, holds)
		}
		time.Sleep(10 * time.Millisecond)
	}
}

// token reads the token of the link of the latest e-mail to an address.
func (m *mailbox) token(t *testing.T, to string) string {
	t.Helper()
	text := m.last(t, to, "token=").Text
	rest := text[strings.Index(text, "token=")+len("token="):]
	return strings.Fields(rest)[0]
}

type world struct {
	t      *testing.T
	srv    *Server
	pool   *pgxpool.Pool
	mail   *mailbox
	now    time.Time
	signer *jose.Signer
}

func newWorld(t *testing.T, limits Limits) *world {
	t.Helper()
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		url = defaultTestDB
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	if err := pool.Ping(ctx); err != nil {
		t.Skipf("no scratch database (%v): set TEST_DATABASE_URL", err)
	}
	if _, err := pool.Exec(ctx, `DROP SCHEMA public CASCADE; CREATE SCHEMA public`); err != nil {
		t.Fatal(err)
	}
	if err := db.Migrate(ctx, pool); err != nil {
		t.Fatal(err)
	}
	v, _, err := vault.Open(t.TempDir(), base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{7}, 32)))
	if err != nil {
		t.Fatal(err)
	}
	seed, _ := jose.NewSeed()
	signer, _ := jose.NewSigner(seed)
	w := &world{t: t, pool: pool, mail: &mailbox{}, now: time.Date(2027, 3, 1, 9, 0, 0, 0, time.UTC), signer: signer}
	if limits == (Limits{}) {
		limits = Limits{Login: 1000, Signup: 1000, Mail: 1000}
	}
	w.srv, err = New(Config{Pool: pool, Vault: v, Mail: w.mail, Signer: signer, PublicURL: "https://directory.example.dz", Limits: limits, SyncMail: true, Now: func() time.Time { return w.now }})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	return w
}

// pass moves the clock.
func (w *world) pass(d time.Duration) { w.now = w.now.Add(d) }

// client is a browser: it keeps the cookies the server sets.
type client struct {
	w       *world
	cookies map[string]string
	// bare leaves out the header of the web application, as a form on another site would
	bare bool
}

func (w *world) client() *client { return &client{w: w, cookies: map[string]string{}} }

type reply struct {
	status int
	raw    []byte
	header http.Header
}

func (r reply) json(t *testing.T, into any) {
	t.Helper()
	if err := json.Unmarshal(r.raw, into); err != nil {
		t.Fatalf("not JSON (%d): %.200s", r.status, r.raw)
	}
}

// code is the code of the error of an answer, "" when it is not an error.
func (r reply) code() string {
	var e struct {
		Error struct{ Code string }
	}
	_ = json.Unmarshal(r.raw, &e)
	return e.Error.Code
}

func (r reply) errorMember(name string) any {
	var e struct{ Error map[string]any }
	_ = json.Unmarshal(r.raw, &e)
	return e.Error[name]
}

func (c *client) send(method, path string, body []byte, headers map[string]string) reply {
	req := httptest.NewRequest(method, path, bytes.NewReader(body))
	req.RemoteAddr = "203.0.113.9:4000"
	if !c.bare {
		req.Header.Set("X-AOS", "1")
	}
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	for name, value := range c.cookies {
		req.AddCookie(&http.Cookie{Name: name, Value: value})
	}
	rec := httptest.NewRecorder()
	c.w.srv.ServeHTTP(rec, req)
	for _, ck := range rec.Result().Cookies() {
		if ck.MaxAge < 0 {
			delete(c.cookies, ck.Name)
		} else {
			c.cookies[ck.Name] = ck.Value
		}
	}
	return reply{rec.Code, rec.Body.Bytes(), rec.Header()}
}

func (c *client) do(method, path string, body any) reply {
	var raw []byte
	if body != nil {
		raw, _ = json.Marshal(body)
	}
	return c.send(method, path, raw, map[string]string{"Content-Type": "application/json"})
}

// want checks the status and, for an error, its code.
func want(t *testing.T, r reply, status int, code string) reply {
	t.Helper()
	if r.status != status || r.code() != code {
		t.Fatalf("got %d %q, want %d %q: %.300s", r.status, r.code(), status, code, r.raw)
	}
	return r
}

// ---- what a test organisation does -------------------------------------------------------

type account struct {
	*client
	email, password string
	secret          []byte // of the second factor, once enabled
	id              int64  // of the organisation
}

func signupBody(name, email, nif string) map[string]any {
	return map[string]any{
		"organisation": map[string]any{"name": name, "legalForm": "SARL", "wilaya": "16", "address": "Alger", "website": "", "identifiers": []map[string]string{{"scheme": "dz:nif", "value": nif}}},
		"person":       map[string]any{"fullName": "Karim Haddad", "role": "Gérant", "email": email, "phone": "0550 00 00 00"},
		"password":     "un mot de passe long",
		"lang":         "en",
	}
}

// join signs an organisation up and confirms its address.
func (w *world) join(name, email, nif string) *account {
	w.t.Helper()
	a := &account{client: w.client(), email: email, password: "un mot de passe long"}
	want(w.t, a.do("POST", "/api/auth/signup", signupBody(name, email, nif)), 201, "")
	var out struct{ Organisation Organisation }
	want(w.t, a.do("POST", "/api/auth/confirm", map[string]string{"token": w.mail.token(w.t, email)}), 200, "").json(w.t, &out)
	a.id = out.Organisation.ID
	return a
}

var pdf = []byte("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n")

// submit gives a document and submits the file.
func (a *account) submit() {
	a.w.t.Helper()
	want(a.w.t, a.send("POST", "/api/organisation/documents?kind=rc", pdf, map[string]string{"Content-Type": "application/pdf", "X-File-Name": "registre%20du%20commerce.pdf"}), 201, "")
	want(a.w.t, a.do("POST", "/api/organisation/submit", nil), 200, "")
}

// code is the current code of the account's second factor. The clock moves by
// one step first: a code is good once, and the last one was used.
func (a *account) code() string {
	a.w.pass(30 * time.Second)
	return totp.Code(a.secret, totp.Step(a.w.now))
}

// secure enables the second factor.
func (a *account) secure() []string {
	a.w.t.Helper()
	var start struct{ Secret, OtpauthUrl string }
	want(a.w.t, a.do("POST", "/api/account/totp/start", nil), 200, "").json(a.w.t, &start)
	a.secret, _ = base32.StdEncoding.WithPadding(base32.NoPadding).DecodeString(start.Secret)
	var done struct{ RecoveryCodes []string }
	want(a.w.t, a.do("POST", "/api/account/totp/confirm", map[string]string{"code": a.code()}), 200, "").json(a.w.t, &done)
	return done.RecoveryCodes
}

// admin signs an administrator in.
func (w *world) admin() *client {
	w.t.Helper()
	password, err := CreateAdmin(context.Background(), w.pool, "admin@directory.example.dz")
	if err != nil {
		w.t.Fatal(err)
	}
	c := w.client()
	want(w.t, c.do("POST", "/api/admin/login", map[string]string{"email": "admin@directory.example.dz", "password": password}), 200, "")
	return c
}

// member is an organisation that went all the way: validated, with a second factor.
func (w *world) member(admin *client, name, email, nif string) *account {
	w.t.Helper()
	a := w.join(name, email, nif)
	a.submit()
	want(w.t, admin.do("POST", "/api/admin/organisations/"+itoa(a.id)+"/validate", map[string]string{"verification": "documents", "note": ""}), 200, "")
	a.secure()
	return a
}

// ---- keys, as an organisation makes them -------------------------------------------------

type testKey struct {
	jwk  jose.JWK
	sign func(input []byte) []byte
}

func newEd25519(t *testing.T) testKey {
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	return testKey{jose.JWK{Kty: "OKP", Crv: "Ed25519", X: base64.RawURLEncoding.EncodeToString(pub)}, func(in []byte) []byte { return ed25519.Sign(priv, in) }}
}

func newP256(t *testing.T) testKey {
	priv, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	raw, _ := priv.PublicKey.Bytes() // 0x04 || X || Y
	enc := base64.RawURLEncoding
	return testKey{jose.JWK{Kty: "EC", Crv: "P-256", X: enc.EncodeToString(raw[1:33]), Y: enc.EncodeToString(raw[33:65])}, func(in []byte) []byte {
		digest := sha256.Sum256(in)
		r, s, _ := ecdsa.Sign(rand.Reader, priv, digest[:])
		out := make([]byte, 64)
		r.FillBytes(out[:32])
		s.FillBytes(out[32:])
		return out
	}}
}

// proof makes a proof of possession as the reference tool does. header lets a
// test write a header that is wrong on purpose.
func (k testKey) proof(challenge string, header map[string]any) string {
	if header == nil {
		header = map[string]any{"alg": k.jwk.Algorithm(), "typ": jose.TypProof, "kid": k.jwk.Thumbprint()}
	}
	enc := base64.RawURLEncoding
	h, _ := json.Marshal(header)
	input := enc.EncodeToString(h) + "." + enc.EncodeToString([]byte(challenge))
	return input + "." + enc.EncodeToString(k.sign([]byte(input)))
}

// deposit deposits a key and returns it as the directory answers.
func (a *account) deposit(k testKey) Key {
	a.w.t.Helper()
	var key Key
	want(a.w.t, a.do("POST", "/api/keys", map[string]any{"jwk": k.jwk, "label": "Cachet"}), 201, "").json(a.w.t, &key)
	return key
}

// publish deposits a key and proves its possession.
func (a *account) publish(k testKey) Key {
	a.w.t.Helper()
	key := a.deposit(k)
	want(a.w.t, a.do("POST", "/api/keys/"+itoa(key.ID)+"/prove", map[string]string{"proof": k.proof(*key.Challenge, nil)}), 200, "").json(a.w.t, &key)
	return key
}

// unsealed opens a sealed answer of the protocol with the key of the directory.
func (w *world) unsealed(r reply, into any) {
	w.t.Helper()
	var sealed jose.Sealed
	r.json(w.t, &sealed)
	payload, err := jose.Open(sealed, w.signer.Public)
	if err != nil {
		w.t.Fatalf("the answer does not open: %v", err)
	}
	if err := json.Unmarshal(payload, into); err != nil {
		w.t.Fatal(err)
	}
}
