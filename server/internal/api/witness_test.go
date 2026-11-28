package api

import (
	"bytes"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"aosdirectory/internal/jose"
)

// Witnessing a seal, as spec/trust.md 5.8 of the standard writes it.

const testDirectory = "directory.example.dz"

// fingerprintOf is the fingerprint of an invented seal.
func fingerprintOf(seal string) string {
	sum := sha256.Sum256([]byte(seal))
	return "sha-256:" + hex.EncodeToString(sum[:])
}

// jws signs a compact JWS over a header and a payload written by the test, so
// that a test can write them wrong on purpose.
func (k testKey) jws(header, payload string) string {
	enc := base64.RawURLEncoding
	input := enc.EncodeToString([]byte(header)) + "." + enc.EncodeToString([]byte(payload))
	return input + "." + enc.EncodeToString(k.sign([]byte(input)))
}

func (k testKey) witnessHeader() string {
	return `{"alg":"` + k.jwk.Algorithm() + `","typ":"aos-witness-request+jws","kid":"` + k.jwk.Thumbprint() + `"}`
}

// request asks for a seal to be witnessed, as the reference tool does.
func (k testKey) request(fingerprint, directory string) string {
	return k.jws(k.witnessHeader(), `{"fingerprint":"`+fingerprint+`","directory":"`+directory+`"}`)
}

// witness posts a request the way a tool does: no cookie, no header of the web application.
func (w *world) witness(body string) reply {
	c := w.client()
	c.bare = true
	return c.send("POST", "/witness", []byte(body), map[string]string{"Content-Type": "application/jose"})
}

func receiptOf(t *testing.T, r reply) string {
	t.Helper()
	var out struct{ Receipt string }
	r.json(t, &out)
	if out.Receipt == "" {
		t.Fatalf("no receipt in %s", r.raw)
	}
	return out.Receipt
}

type publicLog struct {
	Size    int
	Head    string
	Entries []json.RawMessage
}

func (w *world) log(t *testing.T) publicLog {
	t.Helper()
	var log publicLog
	w.unsealed(want(t, w.client().do("GET", "/log.json", nil), 200, ""), &log)
	return log
}

func TestWitness(t *testing.T) {
	w := newWorld(t, Limits{})
	admin := w.admin()
	a := w.member(admin, "SARL Atlas Conseil", "karim@atlas-conseil.dz", "000016000000001")
	b := w.member(admin, "EURL Numidia Tech", "sofiane@numidia.dz", "000031000000002")
	ka, kb := newEd25519(t), newP256(t)
	keyA, keyB := a.publish(ka), b.publish(kb)
	before := w.log(t).Size

	// the address is open to a tool that runs in a page
	opt := w.client().send("OPTIONS", "/witness", nil, nil)
	if opt.status != 204 || opt.header.Get("Access-Control-Allow-Origin") != "*" || opt.header.Get("Access-Control-Allow-Methods") != "POST, OPTIONS" || opt.header.Get("Access-Control-Allow-Headers") != "Content-Type" {
		t.Fatalf("OPTIONS /witness: %d %v", opt.status, opt.header)
	}

	// ---- witnessed now: 201, a receipt sealed by the directory ---------------------------
	w.pass(7 * time.Second)
	at := stamp(w.now)
	fp := fingerprintOf("the seal of a file")
	first := want(t, w.witness(ka.request(fp, testDirectory)), 201, "")
	if first.header.Get("Access-Control-Allow-Origin") != "*" || first.header.Get("Cache-Control") != "no-store" {
		t.Fatalf("headers of a receipt: %v", first.header)
	}
	receipt := receiptOf(t, first)
	got, err := jose.OpenReceipt(receipt, w.signer.Public)
	if err != nil {
		t.Fatalf("the receipt does not open with the key of the directory: %v", err)
	}
	if got.Fingerprint != fp || got.Kid != keyA.Kid || got.WitnessedAt != at || got.Directory != testDirectory || got.Log.Seq != int64(before+1) {
		t.Fatalf("the receipt says %+v", got)
	}
	// the header and the payload, member for member, in the order of the standard
	parts := strings.Split(receipt, ".")
	header, _ := base64.RawURLEncoding.DecodeString(parts[0])
	payload, _ := base64.RawURLEncoding.DecodeString(parts[1])
	if string(header) != `{"alg":"EdDSA","typ":"aos-witness+jws","kid":"`+w.signer.Kid+`"}` {
		t.Fatalf("header of the receipt: %s", header)
	}
	if string(payload) != `{"fingerprint":"`+fp+`","kid":"`+keyA.Kid+`","witnessedAt":"`+at+`","directory":"`+testDirectory+`","log":{"seq":`+itoa(got.Log.Seq)+`,"hash":"`+got.Log.Hash+`"}}` {
		t.Fatalf("payload of the receipt: %s", payload)
	}
	// a receipt is no answer of the directory about a key, and the reverse
	seed, _ := jose.NewSeed()
	impostor, _ := jose.NewSigner(seed)
	if _, err := jose.OpenReceipt(receipt, impostor.Public); err == nil {
		t.Fatal("a receipt opens with the key of another directory")
	}
	if _, err := jose.OpenReceipt(parts[0]+"."+base64.RawURLEncoding.EncodeToString(bytes.Replace(payload, []byte(at), []byte("2026-01-01T00:00:00Z"), 1))+"."+parts[2], w.signer.Public); err == nil {
		t.Fatal("a receipt whose time was changed still opens")
	}

	// ---- the entry of the log: the fingerprint and the time, neither key nor holder -------
	log := w.log(t)
	if log.Size != before+1 {
		t.Fatalf("the log has %d entries, %d were expected", log.Size, before+1)
	}
	if head, err := chain(log.Entries); err != nil || head != log.Head {
		t.Fatalf("the chain does not verify: %v", err)
	}
	var previous struct{ Hash string }
	_ = json.Unmarshal(log.Entries[before-1], &previous)
	entry := `{"seq":` + itoa(got.Log.Seq) + `,"at":"` + at + `","kind":"seal-witnessed","kid":null,"holder":null,"detail":{"fingerprint":"` + fp + `"},"previous":"` + previous.Hash + `","hash":"` + got.Log.Hash + `"}`
	if string(log.Entries[before]) != entry {
		t.Fatalf("the entry is\n%s\nand should be\n%s", log.Entries[before], entry)
	}
	if got.Log.Hash != log.Head {
		t.Fatal("the hash of the receipt is not the hash of the entry")
	}

	// ---- asked again: 200, the first receipt character for character, nothing written ------
	w.pass(3 * time.Hour)
	later := stamp(w.now)
	again := want(t, w.witness(ka.request(fp, testDirectory)), 200, "")
	if receiptOf(t, again) != receipt {
		t.Fatal("asked again, the receipt is not the first one")
	}
	// the name of the directory, case set aside; whitespace around the request
	if receiptOf(t, want(t, w.witness("  "+ka.request(fp, "Directory.Example.DZ")+"\n"), 200, "")) != receipt {
		t.Fatal("the same request with the name in capitals gives another receipt")
	}
	if w.log(t).Size != before+1 {
		t.Fatal("asking again wrote in the log")
	}

	// ---- the same fingerprint asked by another key is witnessed apart ---------------------
	other := want(t, w.witness(kb.request(fp, testDirectory)), 201, "")
	theirs, err := jose.OpenReceipt(receiptOf(t, other), w.signer.Public)
	if err != nil || theirs.Kid != keyB.Kid || theirs.Log.Seq != got.Log.Seq+1 || theirs.WitnessedAt != later {
		t.Fatalf("the receipt of the other key: %+v %v", theirs, err)
	}
	// and the first holder still has its own
	if receiptOf(t, want(t, w.witness(ka.request(fp, testDirectory)), 200, "")) != receipt {
		t.Fatal("another key asking changed the receipt of the first")
	}

	// ---- what the holder is shown, and nobody else ---------------------------------------
	fp2 := fingerprintOf("a second seal")
	want(t, w.witness(ka.request(fp2, testDirectory)), 201, "")
	var mine []Key
	want(t, a.do("GET", "/api/keys", nil), 200, "").json(t, &mine)
	if len(mine) != 1 || mine[0].Witnessed != 2 || mine[0].LastWitnessedAt == nil || *mine[0].LastWitnessedAt != later {
		t.Fatalf("the key of the holder: %+v", mine)
	}
	var shown struct {
		Total    int
		Receipts []Witnessed
	}
	want(t, a.do("GET", "/api/keys/"+itoa(keyA.ID)+"/witnesses", nil), 200, "").json(t, &shown)
	if shown.Total != 2 || len(shown.Receipts) != 2 || shown.Receipts[0].Fingerprint != fp2 || shown.Receipts[1].Fingerprint != fp || shown.Receipts[1].Receipt != receipt || shown.Receipts[1].Log != got.Log {
		t.Fatalf("the receipts shown to the holder: %+v", shown)
	}
	want(t, b.do("GET", "/api/keys/"+itoa(keyA.ID)+"/witnesses", nil), 404, "not_found")
	want(t, w.client().do("GET", "/api/keys/"+itoa(keyA.ID)+"/witnesses", nil), 401, "unauthorized")
	want(t, admin.do("GET", "/api/keys/"+itoa(keyA.ID)+"/witnesses", nil), 401, "unauthorized")
	// nothing the public reads says which key a fingerprint was witnessed for
	for _, path := range []string{"/log.json", "/snapshot.json", "/keys/" + keyA.Kid + ".json", "/organisations/dz:nif/000016000000001.json"} {
		var sealed jose.Sealed
		want(t, w.client().do("GET", path, nil), 200, "").json(t, &sealed)
		raw, err := jose.Open(sealed, w.signer.Public)
		if err != nil {
			t.Fatal(err)
		}
		if path == "/log.json" {
			var l publicLog
			_ = json.Unmarshal(raw, &l)
			for _, e := range l.Entries[before:] {
				if bytes.Contains(e, []byte(keyA.Kid)) || bytes.Contains(e, []byte(keyB.Kid)) || bytes.Contains(e, []byte("Atlas")) {
					t.Fatalf("an entry of a witnessed seal names its key or its holder: %s", e)
				}
			}
		} else if bytes.Contains(raw, []byte(fp)) || bytes.Contains(raw, []byte("witness")) {
			t.Fatalf("%s says something of the seals witnessed", path)
		}
	}
	// the journal of the directory, which its administrators read, keeps the act
	var journal []struct {
		Action       string
		Organisation struct{ Name string }
		Detail       map[string]any
	}
	want(t, admin.do("GET", "/api/admin/journal?organisation="+itoa(a.id), nil), 200, "").json(t, &journal)
	found := 0
	for _, line := range journal {
		if line.Action == "seal-witnessed" && line.Organisation.Name == "SARL Atlas Conseil" && line.Detail["kid"] == keyA.Kid {
			found++
		}
	}
	if found != 2 {
		t.Fatalf("the journal holds %d witnessed seals of the organisation, 2 were expected", found)
	}
}

// Every refusal of the table, in the order the directory checks.
func TestWitnessRefusals(t *testing.T) {
	w := newWorld(t, Limits{})
	admin := w.admin()
	a := w.member(admin, "SARL Atlas Conseil", "karim@atlas-conseil.dz", "000016000000001")
	ka := newEd25519(t)
	keyA := a.publish(ka)
	fp := fingerprintOf("a seal")
	good := `{"fingerprint":"` + fp + `","directory":"` + testDirectory + `"}`
	kid := ka.jwk.Thumbprint()
	size := w.log(t).Size

	// 1. not a request
	for name, body := range map[string]string{
		"nothing":                   "",
		"not a JWS":                 "a seal, please",
		"two parts":                 "abc.def",
		"another type":              ka.jws(`{"alg":"EdDSA","typ":"aos-proof+jws","kid":"`+kid+`"}`, good),
		"no type":                   ka.jws(`{"alg":"EdDSA","kid":"`+kid+`"}`, good),
		"an algorithm not allowed":  ka.jws(`{"alg":"HS256","typ":"aos-witness-request+jws","kid":"`+kid+`"}`, good),
		"none":                      ka.jws(`{"alg":"none","typ":"aos-witness-request+jws","kid":"`+kid+`"}`, good),
		"a key brought along":       ka.jws(`{"alg":"EdDSA","typ":"aos-witness-request+jws","kid":"`+kid+`","jwk":{"kty":"OKP","crv":"Ed25519","x":"`+ka.jwk.X+`"}}`, good),
		"crit":                      ka.jws(`{"alg":"EdDSA","typ":"aos-witness-request+jws","kid":"`+kid+`","crit":["exp"]}`, good),
		"a header member twice":     ka.jws(`{"alg":"EdDSA","typ":"aos-witness-request+jws","kid":"x","kid":"`+kid+`"}`, good),
		"kid not a string":          ka.jws(`{"alg":"EdDSA","typ":"aos-witness-request+jws","kid":7}`, good),
		"a payload that is no JSON": ka.jws(ka.witnessHeader(), fp),
		"a payload member more":     ka.jws(ka.witnessHeader(), `{"fingerprint":"`+fp+`","directory":"`+testDirectory+`","file":"amine.hr"}`),
		"a payload member twice":    ka.jws(ka.witnessHeader(), `{"fingerprint":"`+fingerprintOf("another")+`","fingerprint":"`+fp+`","directory":"`+testDirectory+`"}`),
		"no directory":              ka.jws(ka.witnessHeader(), `{"fingerprint":"`+fp+`"}`),
		"a fingerprint in capitals": ka.jws(ka.witnessHeader(), `{"fingerprint":"`+strings.ToUpper(fp)+`","directory":"`+testDirectory+`"}`),
		"a fingerprint too short":   ka.jws(ka.witnessHeader(), `{"fingerprint":"sha-256:abcd","directory":"`+testDirectory+`"}`),
		"another digest":            ka.jws(ka.witnessHeader(), `{"fingerprint":"sha-512:`+strings.Repeat("a", 64)+`","directory":"`+testDirectory+`"}`),
		"too large":                 ka.request(fp, testDirectory) + strings.Repeat("A", 9000),
	} {
		r := w.witness(body)
		if r.status != 400 || r.code() != "invalid" {
			t.Errorf("%s: got %d %q, want 400 invalid", name, r.status, r.code())
		}
		if r.header.Get("Access-Control-Allow-Origin") != "*" {
			t.Errorf("%s: the refusal is not open to every origin", name)
		}
	}

	// 2. a request for another directory, even well signed
	want(t, w.witness(ka.request(fp, "another-directory.example")), 400, "wrong_directory")
	want(t, w.witness(ka.request(fp, "https://"+testDirectory)), 400, "wrong_directory")

	// 3. a key the directory does not publish: unknown, or deposited and never proved
	stranger := newEd25519(t)
	want(t, w.witness(stranger.request(fp, testDirectory)), 404, "unknown_key")
	waiting := newEd25519(t)
	a.deposit(waiting)
	want(t, w.witness(waiting.request(fp, testDirectory)), 404, "unknown_key")

	// 4. the signature: made by another key that names this one; changed; of another type than the key
	forged := stranger.jws(ka.witnessHeader(), good)
	want(t, w.witness(forged), 403, "signature_invalid")
	real := ka.request(fp, testDirectory)
	parts := strings.Split(real, ".")
	swapped := parts[0] + "." + base64.RawURLEncoding.EncodeToString([]byte(`{"fingerprint":"`+fingerprintOf("another seal")+`","directory":"`+testDirectory+`"}`)) + "." + parts[2]
	want(t, w.witness(swapped), 403, "signature_invalid")
	want(t, w.witness(ka.jws(`{"alg":"ES256","typ":"aos-witness-request+jws","kid":"`+kid+`"}`, good)), 403, "signature_invalid")

	if now := w.log(t).Size; now != size {
		t.Fatalf("a refused request wrote in the log: %d entries, %d before", now, size)
	}

	// 5. a key that is no longer believed: replaced, revoked, or of a holder that closed
	want(t, w.witness(real), 201, "")
	want(t, a.do("POST", "/api/keys/"+itoa(keyA.ID)+"/close", map[string]string{"code": a.code()}), 200, "")
	want(t, w.witness(ka.request(fingerprintOf("after the key was replaced"), testDirectory)), 403, "key_not_active")
	// what it witnessed before stays witnessed, but is no longer answered: the key is not believed today
	want(t, w.witness(real), 403, "key_not_active")

	k2 := newP256(t)
	key2 := a.publish(k2)
	want(t, w.witness(k2.request(fp, testDirectory)), 201, "")
	want(t, a.do("POST", "/api/keys/"+itoa(key2.ID)+"/revoke", map[string]string{"reason": "compromised", "code": a.code()}), 200, "")
	want(t, w.witness(k2.request(fingerprintOf("with a stolen key"), testDirectory)), 403, "key_not_active")

	b := w.member(admin, "EURL Numidia Tech", "sofiane@numidia.dz", "000031000000002")
	kb := newEd25519(t)
	b.publish(kb)
	want(t, w.witness(kb.request(fp, testDirectory)), 201, "")
	want(t, admin.do("POST", "/api/admin/organisations/"+itoa(b.id)+"/close", map[string]string{"closedOn": "2027-02-28", "note": ""}), 200, "")
	want(t, w.witness(kb.request(fingerprintOf("after the company closed"), testDirectory)), 403, "key_not_active")

	// the log is still a chain, and holds one entry for each seal witnessed
	log := w.log(t)
	if head, err := chain(log.Entries); err != nil || head != log.Head {
		t.Fatalf("the chain does not verify: %v", err)
	}
	witnessed := 0
	for _, e := range log.Entries {
		if bytes.Contains(e, []byte(`"kind":"seal-witnessed"`)) {
			witnessed++
		}
	}
	if witnessed != 3 {
		t.Fatalf("%d seals in the log, 3 were witnessed", witnessed)
	}
}

func TestWitnessLimits(t *testing.T) {
	// a key has an allowance, which only its holder can use up
	w := newWorld(t, Limits{Login: 1000, Signup: 1000, Mail: 1000, Witness: 3, WitnessVisitor: 1000})
	admin := w.admin()
	a := w.member(admin, "SARL Atlas Conseil", "karim@atlas-conseil.dz", "000016000000001")
	ka, stranger := newEd25519(t), newEd25519(t)
	a.publish(ka)
	for i := 0; i < 10; i++ {
		// requests that name the key without holding it: refused, and not counted against it
		want(t, w.witness(stranger.jws(ka.witnessHeader(), `{"fingerprint":"`+fingerprintOf("x")+`","directory":"`+testDirectory+`"}`)), 403, "signature_invalid")
	}
	want(t, w.witness(ka.request(fingerprintOf("one"), testDirectory)), 201, "")
	want(t, w.witness(ka.request(fingerprintOf("two"), testDirectory)), 201, "")
	want(t, w.witness(ka.request(fingerprintOf("one"), testDirectory)), 200, "")
	limited := want(t, w.witness(ka.request(fingerprintOf("three"), testDirectory)), 429, "rate_limited")
	if limited.header.Get("Access-Control-Allow-Origin") != "*" {
		t.Fatal("the refusal is not open to every origin")
	}
	w.pass(61 * time.Minute)
	want(t, w.witness(ka.request(fingerprintOf("three"), testDirectory)), 201, "")

	// a visitor has one too, whatever it sends
	w = newWorld(t, Limits{Login: 1000, Signup: 1000, Mail: 1000, Witness: 1000, WitnessVisitor: 2})
	want(t, w.witness("junk"), 400, "invalid")
	want(t, w.witness("junk"), 400, "invalid")
	want(t, w.witness("junk"), 429, "rate_limited")
}

// The reference implementation of the standard and this server understand
// each other: the server takes a request the reference made, and the
// reference takes the receipt the server answers, alone and against the log.
func TestWitnessWithTheReference(t *testing.T) {
	src := os.Getenv("AOS_REFERENCE")
	if src == "" {
		src = filepath.Join("..", "..", "..", "..", "algeria-open-standard", "impl", "js", "src")
	}
	src, _ = filepath.Abs(src)
	if _, err := os.Stat(filepath.Join(src, "witness.mjs")); err != nil {
		t.Skipf("the reference implementation is not at %s: set AOS_REFERENCE to its src folder", src)
	}
	if _, err := exec.LookPath("node"); err != nil {
		t.Skip("node is not installed")
	}
	dir := t.TempDir()
	script := filepath.Join(dir, "run.mjs")
	url := "file:///" + filepath.ToSlash(src)
	if err := os.WriteFile(script, []byte(`
import { readFileSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { generateKey, keyId, publicJwk, prove } from '`+url+`/seal.mjs'
import { witnessRequest, checkReceipt, checkReceiptAgainstLog, sealFingerprint } from '`+url+`/witness.mjs'
const [step, file, ...rest] = process.argv.slice(2)
const b64u = (v) => Buffer.from(v).toString('base64url')
if (step === 'key') {
  const key = generateKey()
  // a seal of this key: only its protected header and its signature count for a fingerprint
  const entry = { protected: b64u(JSON.stringify({ alg: 'EdDSA', typ: 'aos-seal+jws', kid: keyId(key), aosKind: 'seal', aosRole: 'issuer' })), signature: b64u(randomBytes(64)) }
  writeFileSync(file, JSON.stringify({ key, entry }))
  console.log(JSON.stringify({ jwk: publicJwk(key), fingerprint: sealFingerprint(entry) }))
} else if (step === 'ask') {
  const { key, entry } = JSON.parse(readFileSync(file, 'utf8'))
  const [challenge, directory] = rest
  console.log(JSON.stringify({ proof: prove(challenge, key), request: witnessRequest(entry, key, directory) }))
} else {
  const { entry } = JSON.parse(readFileSync(file, 'utf8'))
  const { receipt, directory, entries } = JSON.parse(readFileSync(rest[0], 'utf8'))
  const found = checkReceipt(receipt, entry, [directory])
  const stranger = checkReceipt(receipt, entry, [])
  const other = checkReceipt(receipt, { ...entry, signature: b64u(randomBytes(64)) }, [directory])
  console.log(JSON.stringify({ found, stranger: stranger.status, other: other.status, log: found.status === 'proven' ? checkReceiptAgainstLog(found, sealFingerprint(entry), entries) : null }))
}
`), 0o600); err != nil {
		t.Fatal(err)
	}
	node := func(into any, args ...string) {
		t.Helper()
		out, err := exec.Command("node", append([]string{script}, args...)...).Output()
		if err != nil {
			detail := ""
			if exit, ok := err.(*exec.ExitError); ok {
				detail = string(exit.Stderr)
			}
			t.Fatalf("the reference failed: %v\n%s", err, detail)
		}
		if err := json.Unmarshal(out, into); err != nil {
			t.Fatalf("the reference answered %s", out)
		}
	}

	w := newWorld(t, Limits{})
	a := w.member(w.admin(), "SARL Atlas Conseil", "karim@atlas-conseil.dz", "000016000000001")
	state := filepath.Join(dir, "key.json")
	var made struct {
		JWK         jose.JWK
		Fingerprint string
	}
	node(&made, "key", state)
	var key Key
	want(t, a.do("POST", "/api/keys", map[string]any{"jwk": made.JWK, "label": "Seal"}), 201, "").json(t, &key)
	var asked struct{ Proof, Request string }
	node(&asked, "ask", state, *key.Challenge, "https://"+testDirectory)
	want(t, a.do("POST", "/api/keys/"+itoa(key.ID)+"/prove", map[string]string{"proof": asked.Proof}), 200, "")

	receipt := receiptOf(t, want(t, w.witness(asked.Request), 201, ""))
	given, err := jose.OpenReceipt(receipt, w.signer.Public)
	if err != nil || given.Fingerprint != made.Fingerprint {
		t.Fatalf("the receipt is not of the fingerprint the reference computed: %+v %v", given, err)
	}
	input := filepath.Join(dir, "receipt.json")
	raw, _ := json.Marshal(map[string]any{"receipt": receipt, "directory": map[string]any{"kid": w.signer.Kid, "jwk": w.signer.Public, "name": "test directory"}, "entries": w.log(t).Entries})
	if err := os.WriteFile(input, raw, 0o600); err != nil {
		t.Fatal(err)
	}
	var judged struct {
		Found struct {
			Status string
			At     string
			By     struct{ Kid, Name string }
			Log    jose.ReceiptLog
			Why    string
		}
		Stranger, Other string
		Log             struct {
			Found, Matches bool
			Why            string
		}
	}
	node(&judged, "check", state, input)
	if judged.Found.Status != "proven" || judged.Found.At != given.WitnessedAt || judged.Found.By.Kid != w.signer.Kid || judged.Found.Log != given.Log {
		t.Fatalf("the reference does not take the receipt: %+v", judged.Found)
	}
	if judged.Stranger != "unknown-directory" || judged.Other != "invalid" {
		t.Fatalf("the reference judged a receipt without the key of the directory %q and beside another seal %q", judged.Stranger, judged.Other)
	}
	if !judged.Log.Found || !judged.Log.Matches {
		t.Fatalf("the reference does not find the receipt in the log: %+v", judged.Log)
	}
}
