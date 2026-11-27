package api

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"aosdirectory/internal/jose"
)

// The whole life of an account, from the sign-up to a key the public can read.
func TestLifeOfAnAccount(t *testing.T) {
	w := newWorld(t, Limits{})
	c := w.client()
	const email = "karim@atlas-conseil.dz"

	want(t, c.do("POST", "/api/auth/signup", signupBody("SARL Atlas Conseil", email, "0000 1600 0000 001")), 201, "")
	// the address is not confirmed: the right password opens nothing yet, and says why
	want(t, c.do("POST", "/api/auth/login", map[string]string{"email": email, "password": "un mot de passe long"}), 403, "email_unconfirmed")
	want(t, c.do("GET", "/api/auth/me", nil), 401, "unauthorized")

	var me struct {
		User         User
		Organisation Organisation
	}
	want(t, c.do("POST", "/api/auth/confirm", map[string]string{"token": w.mail.token(t, email)}), 200, "").json(t, &me)
	if !me.User.EmailConfirmed || me.Organisation.Status != "incomplete" || me.Organisation.Identifiers[0].Value != "000016000000001" {
		t.Fatalf("after the confirmation: %+v %+v", me.User, me.Organisation)
	}
	want(t, c.do("GET", "/api/auth/me", nil), 200, "")

	// the file: a profile, a document, the submission
	var file struct {
		Organisation Organisation
		Documents    []Document
		Steps        map[string]bool
	}
	want(t, c.do("GET", "/api/organisation", nil), 200, "").json(t, &file)
	if !file.Steps["emailConfirmed"] || !file.Steps["profileComplete"] || file.Steps["documentsProvided"] || file.Steps["submitted"] {
		t.Fatalf("steps before the documents: %v", file.Steps)
	}
	want(t, c.do("POST", "/api/organisation/submit", nil), 409, "incomplete")
	var saved Organisation
	want(t, c.do("PUT", "/api/organisation", map[string]any{"name": "SARL Atlas Conseil", "legalForm": "SARL", "wilaya": "16", "address": "12 rue Didouche, Alger", "website": "https://www.atlas-conseil.dz/contact",
		"identifiers": []map[string]string{{"scheme": "dz:nif", "value": "000016000000001"}, {"scheme": "dz:rc", "value": "16/00-0000001 b23"}}}), 200, "").json(t, &saved)
	if saved.Website != "atlas-conseil.dz" || len(saved.Identifiers) != 2 || saved.Identifiers[1].Value != "16/00-0000001B23" {
		t.Fatalf("saved organisation: %+v", saved)
	}
	var doc Document
	want(t, c.send("POST", "/api/organisation/documents?kind=rc", pdf, map[string]string{"Content-Type": "image/png", "X-File-Name": "..%2F..%2Fregistre%20du%20commerce.pdf"}), 201, "").json(t, &doc)
	// the type is the one of the file, whatever the browser said; the name is a name, not a path
	if doc.MediaType != "application/pdf" || doc.Filename != "registre du commerce.pdf" || doc.Size != len(pdf) {
		t.Fatalf("document: %+v", doc)
	}
	back := want(t, c.do("GET", "/api/organisation/documents/"+itoa(doc.ID)+"/file", nil), 200, "")
	if !bytes.Equal(back.raw, pdf) || back.header.Get("Content-Security-Policy") != "sandbox; default-src 'none'" || back.header.Get("X-Content-Type-Options") != "nosniff" {
		t.Fatalf("the document does not come back as it was given, or without its guards: %v", back.header)
	}
	var org Organisation
	want(t, c.do("POST", "/api/organisation/submit", nil), 200, "").json(t, &org)
	if org.Status != "in_review" || org.SubmittedAt == nil {
		t.Fatalf("submitted: %+v", org)
	}
	// with the directory: nothing changes any more
	want(t, c.do("PUT", "/api/organisation", map[string]any{"name": "Autre nom"}), 409, "locked")
	want(t, c.send("POST", "/api/organisation/documents?kind=nif", pdf, nil), 409, "locked")
	want(t, c.do("DELETE", "/api/organisation/documents/"+itoa(doc.ID), nil), 409, "locked")
	want(t, c.do("GET", "/api/keys", nil), 409, "not_validated")
	// not public yet
	want(t, c.do("GET", "/api/directory/organisations/"+itoa(org.ID), nil), 404, "not_found")

	// the administration reads the file and validates it
	admin := w.admin()
	var queue []struct {
		Organisation Organisation
		Contact      User
		Documents    int
	}
	want(t, admin.do("GET", "/api/admin/organisations?status=in_review", nil), 200, "").json(t, &queue)
	if len(queue) != 1 || queue[0].Contact.Email != email || queue[0].Documents != 1 {
		t.Fatalf("queue: %+v", queue)
	}
	if got := want(t, admin.do("GET", "/api/admin/documents/"+itoa(doc.ID)+"/file", nil), 200, ""); !bytes.Equal(got.raw, pdf) {
		t.Fatal("the administrator does not read the document")
	}
	want(t, admin.do("POST", "/api/admin/organisations/"+itoa(org.ID)+"/validate", map[string]string{"verification": "sure"}), 400, "invalid")
	want(t, admin.do("POST", "/api/admin/organisations/"+itoa(org.ID)+"/validate", map[string]string{"verification": "documents", "note": "RC lu"}), 200, "").json(t, &org)
	if org.Status != "validated" || *org.Verification != "documents" {
		t.Fatalf("validated: %+v", org)
	}
	want(t, admin.do("POST", "/api/admin/organisations/"+itoa(org.ID)+"/validate", map[string]string{"verification": "documents"}), 409, "conflict")
	w.mail.last(t, email, "is validated")

	// keys ask for the second factor
	a := &account{client: c, email: email, password: "un mot de passe long", id: org.ID}
	ed := newEd25519(t)
	want(t, c.do("POST", "/api/keys", map[string]any{"jwk": ed.jwk, "label": "Cachet 2027"}), 409, "totp_needed")
	codes := a.secure()
	if len(codes) != 8 || len(codes[0]) != 11 {
		t.Fatalf("recovery codes: %v", codes)
	}

	// signing in again: the password, then the code, which is good once
	c2 := w.client()
	login := map[string]string{"email": email, "password": a.password}
	want(t, c2.do("POST", "/api/auth/login", login), 401, "totp_required")
	login["code"] = "000000"
	want(t, c2.do("POST", "/api/auth/login", login), 401, "totp_invalid")
	login["code"] = a.code()
	want(t, c2.do("POST", "/api/auth/login", login), 200, "")
	want(t, w.client().do("POST", "/api/auth/login", login), 401, "totp_invalid")
	// a recovery code opens the account once
	login["code"] = strings.ToUpper(codes[0])
	want(t, w.client().do("POST", "/api/auth/login", login), 200, "")
	want(t, w.client().do("POST", "/api/auth/login", login), 401, "totp_invalid")

	// the key: deposited, proved, published
	key := a.deposit(ed)
	if key.Status != "pending_proof" || key.Kid != ed.jwk.Thumbprint() || !strings.HasPrefix(*key.Challenge, "aos-directory-proof:v1:directory.example.dz:"+itoa(org.ID)+":"+key.Kid+":") {
		t.Fatalf("deposited key: %+v", key)
	}
	want(t, c.do("GET", "/keys/"+key.Kid+".json", nil), 404, "not_found")
	want(t, c.do("POST", "/api/keys/"+itoa(key.ID)+"/prove", map[string]string{"proof": ed.proof(*key.Challenge, nil)}), 200, "").json(t, &key)
	if key.Status != "active" || key.Challenge != nil || key.ValidFrom == nil {
		t.Fatalf("proved key: %+v", key)
	}
	want(t, c.do("POST", "/api/keys/"+itoa(key.ID)+"/prove", map[string]string{"proof": "a.b.c"}), 409, "conflict")
	want(t, c.do("DELETE", "/api/keys/"+itoa(key.ID), nil), 409, "conflict")
	w.mail.last(t, email, "is published")

	// what the public reads
	anyone := w.client()
	var found []PublicOrganisation
	for _, q := range []string{"atlas", "0000 1600 0000 001", "16/00-0000001B23", key.Kid[:12], ""} {
		want(t, anyone.do("GET", "/api/directory/search?q="+strings.ReplaceAll(q, " ", "+"), nil), 200, "").json(t, &found)
		if len(found) != 1 || found[0].Name != "SARL Atlas Conseil" || len(found[0].Keys) != 1 || found[0].Keys[0].Status != "active" {
			t.Fatalf("search %q: %+v", q, found)
		}
	}
	want(t, anyone.do("GET", "/api/directory/search?q=numidia", nil), 200, "").json(t, &found)
	if len(found) != 0 {
		t.Fatalf("search for another name: %+v", found)
	}

	// what a verifier reads: sealed by the key of the directory, open to every origin
	var directory struct {
		Kid string
		JWK jose.JWK
	}
	want(t, anyone.do("GET", "/.well-known/aos/directory-key.json", nil), 200, "").json(t, &directory)
	if directory.Kid != w.signer.Kid || directory.JWK != w.signer.Public {
		t.Fatalf("directory key: %+v", directory)
	}
	var entry Entry
	answer := want(t, anyone.do("GET", "/keys/"+key.Kid+".json", nil), 200, "")
	w.unsealed(answer, &entry)
	if answer.header.Get("Access-Control-Allow-Origin") != "*" || entry.JWK != ed.jwk || entry.Source != "registry" || *entry.Verification != "documents" ||
		entry.Holder.Name != "SARL Atlas Conseil" || len(entry.Holder.Identifiers) != 2 || entry.ValidUntil != nil || entry.RevokedAt != nil {
		t.Fatalf("entry: %+v", entry)
	}
	var holder struct {
		Holder Holder
		Keys   []Entry
	}
	// a number of the registre du commerce holds a slash: it travels encoded
	w.unsealed(want(t, anyone.do("GET", "/organisations/dz:rc/16%2F00-0000001B23.json", nil), 200, ""), &holder)
	if holder.Holder.Name != "SARL Atlas Conseil" || len(holder.Keys) != 1 {
		t.Fatalf("by identifier: %+v", holder)
	}
	want(t, anyone.do("GET", "/organisations/dz:nif/999.json", nil), 404, "not_found")
	var snapshot struct {
		GeneratedAt string
		Keys        []Entry
	}
	w.unsealed(want(t, anyone.do("GET", "/snapshot.json", nil), 200, ""), &snapshot)
	if len(snapshot.Keys) != 1 || snapshot.Keys[0].Kid != key.Kid {
		t.Fatalf("snapshot: %+v", snapshot)
	}
	var meta struct {
		Counts map[string]int
		Log    struct {
			Size int
			Head string
		}
	}
	want(t, anyone.do("GET", "/api/meta", nil), 200, "").json(t, &meta)
	if meta.Counts["organisations"] != 1 || meta.Counts["keys"] != 1 || meta.Log.Size != 2 {
		t.Fatalf("meta: %+v", meta)
	}

	// the key is replaced: closed, with the code of the second factor
	want(t, c.do("POST", "/api/keys/"+itoa(key.ID)+"/close", map[string]string{"code": "123456"}), 400, "totp_invalid")
	want(t, c.do("POST", "/api/keys/"+itoa(key.ID)+"/close", map[string]string{"code": a.code()}), 200, "").json(t, &key)
	if key.Status != "closed" || key.ValidUntil == nil {
		t.Fatalf("closed key: %+v", key)
	}
	// a second key, on P-256, then revoked as compromised since an hour ago
	p256 := newP256(t)
	second := a.publish(p256)
	if second.Algorithm != "ES256" || second.Status != "active" {
		t.Fatalf("P-256 key: %+v", second)
	}
	since := w.now.Add(-time.Hour).Format(time.RFC3339)
	want(t, c.do("POST", "/api/keys/"+itoa(second.ID)+"/revoke", map[string]string{"reason": "lost", "code": a.code()}), 400, "invalid")
	want(t, c.do("POST", "/api/keys/"+itoa(second.ID)+"/revoke", map[string]string{"reason": "compromised", "since": w.now.Add(time.Hour).Format(time.RFC3339), "code": a.code()}), 400, "invalid")
	want(t, c.do("POST", "/api/keys/"+itoa(second.ID)+"/revoke", map[string]string{"reason": "compromised", "since": since, "code": a.code()}), 200, "").json(t, &second)
	if second.Status != "revoked" || *second.RevokedAt != since || *second.RevocationReason != "compromised" {
		t.Fatalf("revoked key: %+v", second)
	}
	w.unsealed(want(t, anyone.do("GET", "/keys/"+second.Kid+".json", nil), 200, ""), &entry)
	if *entry.RevokedAt != since || *entry.RevocationReason != "compromised" {
		t.Fatalf("revoked entry: %+v", entry)
	}
	// the second factor stays while a key is in service; none is now
	third := a.publish(newEd25519(t))
	want(t, c.do("POST", "/api/account/totp/disable", map[string]string{"password": a.password, "code": a.code()}), 409, "keys_need_totp")
	want(t, c.do("POST", "/api/keys/"+itoa(third.ID)+"/close", map[string]string{"code": a.code()}), 200, "")
	want(t, c.do("POST", "/api/account/totp/disable", map[string]string{"password": "pas le bon mot", "code": a.code()}), 400, "credentials")
	want(t, c.do("POST", "/api/account/totp/disable", map[string]string{"password": a.password, "code": a.code()}), 204, "")
	want(t, c.do("POST", "/api/keys", map[string]any{"jwk": newEd25519(t).jwk, "label": ""}), 409, "totp_needed")

	// the organisation ceases: its keys stay published, with the day it closed
	want(t, admin.do("POST", "/api/admin/organisations/"+itoa(org.ID)+"/close", map[string]string{"closedOn": "2031-01-01"}), 400, "invalid")
	want(t, admin.do("POST", "/api/admin/organisations/"+itoa(org.ID)+"/close", map[string]string{"closedOn": "2027-02-28", "note": "radiée"}), 200, "").json(t, &org)
	if org.Status != "closed" || *org.ClosedOn != "2027-02-28" {
		t.Fatalf("closed organisation: %+v", org)
	}
	w.unsealed(want(t, anyone.do("GET", "/keys/"+key.Kid+".json", nil), 200, ""), &entry)
	if *entry.HolderClosedOn != "2027-02-28" {
		t.Fatalf("entry of a closed holder: %+v", entry)
	}
	want(t, c.do("GET", "/api/keys", nil), 409, "not_validated")

	// every act left a line in the journal, and the administration reads it
	var journal []journalEntry
	want(t, admin.do("GET", "/api/admin/journal?organisation="+itoa(org.ID), nil), 200, "").json(t, &journal)
	seen := map[string]bool{}
	for _, e := range journal {
		seen[e.Action] = true
	}
	for _, action := range []string{"signup", "email-confirmed", "document-added", "organisation-submitted", "document-read", "organisation-validated", "totp-enabled",
		"key-deposited", "key-registered", "key-closed", "key-revoked", "totp-disabled", "organisation-closed"} {
		if !seen[action] {
			t.Errorf("the journal has no line for %q", action)
		}
	}
	var detail struct {
		Organisation Organisation
		Keys         []Key
		Journal      []journalEntry
	}
	want(t, admin.do("GET", "/api/admin/organisations/"+itoa(org.ID), nil), 200, "").json(t, &detail)
	if len(detail.Keys) != 3 || len(detail.Journal) == 0 {
		t.Fatalf("detail: %d keys, %d lines", len(detail.Keys), len(detail.Journal))
	}
	var overview struct{ Counts map[string]int }
	want(t, admin.do("GET", "/api/admin/overview", nil), 200, "").json(t, &overview)
	if overview.Counts["closed"] != 1 || overview.Counts["keysRevoked"] != 1 || overview.Counts["keysActive"] != 0 {
		t.Fatalf("overview: %v", overview.Counts)
	}
}

// What the forms refuse, each with the code and the field the contract names.
func TestRefusals(t *testing.T) {
	w := newWorld(t, Limits{})
	c := w.client()
	field := func(change func(body map[string]any), code, name string) {
		t.Helper()
		body := signupBody("SARL Atlas Conseil", "karim@atlas-conseil.dz", "000016000000001")
		change(body)
		r := want(t, c.do("POST", "/api/auth/signup", body), map[string]int{"invalid": 400, "email_taken": 409, "identifier_taken": 409}[code], code)
		if got := r.errorMember("field"); got != name {
			t.Fatalf("field %v, want %q", got, name)
		}
	}
	orgOf := func(b map[string]any) map[string]any { return b["organisation"].(map[string]any) }
	person := func(b map[string]any) map[string]any { return b["person"].(map[string]any) }
	field(func(b map[string]any) { orgOf(b)["name"] = " " }, "invalid", "organisation.name")
	field(func(b map[string]any) { orgOf(b)["wilaya"] = "Alger" }, "invalid", "organisation.wilaya")
	field(func(b map[string]any) { orgOf(b)["website"] = "pas un domaine" }, "invalid", "organisation.website")
	field(func(b map[string]any) {
		orgOf(b)["identifiers"] = []map[string]string{{"scheme": "fr:siren", "value": "1"}}
	}, "invalid", "organisation.identifiers")
	field(func(b map[string]any) {
		orgOf(b)["identifiers"] = []map[string]string{{"scheme": "dz:nif", "value": "1"}, {"scheme": "dz:nif", "value": "2"}}
	}, "invalid", "organisation.identifiers")
	field(func(b map[string]any) { person(b)["fullName"] = "K" }, "invalid", "person.fullName")
	field(func(b map[string]any) { person(b)["email"] = "karim@atlas" }, "invalid", "person.email")
	field(func(b map[string]any) { b["password"] = "court" }, "invalid", "password")
	// a member the server does not know is said, not ignored
	want(t, c.do("POST", "/api/auth/signup", map[string]any{"organisation": map[string]any{"name": "X", "admin": true}}), 400, "invalid")
	// a request that changes something without the header of the web application is not ours
	bare := w.client()
	bare.bare = true
	want(t, bare.do("POST", "/api/auth/signup", signupBody("SARL Atlas Conseil", "karim@atlas-conseil.dz", "1")), 403, "csrf")
	want(t, bare.do("POST", "/api/auth/logout", nil), 403, "csrf")
	want(t, bare.do("GET", "/api/meta", nil), 200, "")
	want(t, c.do("GET", "/api/nothing-here", nil), 404, "not_found")

	// links: wrong, used, expired
	want(t, c.do("POST", "/api/auth/signup", signupBody("SARL Atlas Conseil", "karim@atlas-conseil.dz", "000016000000001")), 201, "")
	field(func(b map[string]any) {}, "email_taken", "person.email")
	token := w.mail.token(t, "karim@atlas-conseil.dz")
	want(t, c.do("POST", "/api/auth/confirm", map[string]string{"token": "pas-un-jeton"}), 400, "token_invalid")
	w.pass(49 * time.Hour)
	want(t, c.do("POST", "/api/auth/confirm", map[string]string{"token": token}), 400, "token_expired")
	want(t, c.do("POST", "/api/auth/resend", map[string]string{"email": "karim@atlas-conseil.dz"}), 204, "")
	want(t, c.do("POST", "/api/auth/resend", map[string]string{"email": "inconnu@nulle-part.dz"}), 204, "")
	fresh := w.mail.token(t, "karim@atlas-conseil.dz")
	if fresh == token {
		t.Fatal("the new link is the old one")
	}
	want(t, c.do("POST", "/api/auth/confirm", map[string]string{"token": fresh}), 200, "")
	want(t, w.client().do("POST", "/api/auth/confirm", map[string]string{"token": fresh}), 400, "token_invalid")

	// sign-in: the same answer for a wrong password and an unknown address
	want(t, w.client().do("POST", "/api/auth/login", map[string]string{"email": "karim@atlas-conseil.dz", "password": "pas le bon mot"}), 401, "credentials")
	want(t, w.client().do("POST", "/api/auth/login", map[string]string{"email": "inconnu@nulle-part.dz", "password": "un mot de passe long"}), 401, "credentials")

	// documents: what is not a document, what is too heavy, what kind is unknown
	want(t, c.send("POST", "/api/organisation/documents?kind=rc", []byte("<html><script>alert(1)</script>"), map[string]string{"Content-Type": "application/pdf"}), 400, "invalid")
	want(t, c.send("POST", "/api/organisation/documents?kind=passport", pdf, nil), 400, "invalid")
	want(t, c.send("POST", "/api/organisation/documents?kind=rc", append([]byte("%PDF-"), make([]byte, 5<<20)...), nil), 413, "too_large")
	missing := want(t, c.do("POST", "/api/organisation/submit", nil), 409, "incomplete").errorMember("missing")
	if list, _ := missing.([]any); len(list) != 1 || list[0] != "documents" {
		t.Fatalf("missing: %v", missing)
	}
	// without an official identifier the file is not complete either
	want(t, c.do("PUT", "/api/organisation", map[string]any{"name": "SARL Atlas Conseil", "identifiers": []map[string]string{{"scheme": "domain", "value": "atlas-conseil.dz"}}}), 200, "")
	missing = want(t, c.do("POST", "/api/organisation/submit", nil), 409, "incomplete").errorMember("missing")
	if list, _ := missing.([]any); len(list) != 2 {
		t.Fatalf("missing: %v", missing)
	}

	// a document can be withdrawn while the file is the organisation's
	var doc Document
	want(t, c.send("POST", "/api/organisation/documents?kind=other", []byte("\x89PNG\r\n\x1a\n...."), map[string]string{"X-File-Name": "scan.png"}), 201, "").json(t, &doc)
	want(t, c.do("DELETE", "/api/organisation/documents/"+itoa(doc.ID), nil), 204, "")
	want(t, c.do("GET", "/api/organisation/documents/"+itoa(doc.ID)+"/file", nil), 404, "not_found")

	// a forgotten password: the link works once, for an hour, and closes every session
	want(t, c.do("POST", "/api/auth/forgot", map[string]string{"email": "karim@atlas-conseil.dz"}), 204, "")
	want(t, c.do("POST", "/api/auth/forgot", map[string]string{"email": "inconnu@nulle-part.dz"}), 204, "")
	reset := w.mail.last(t, "karim@atlas-conseil.dz", "/password?token=")
	link := reset.Text[strings.Index(reset.Text, "token=")+6:]
	link = strings.Fields(link)[0]
	want(t, w.client().do("POST", "/api/auth/reset", map[string]string{"token": link, "password": "court"}), 400, "invalid")
	want(t, w.client().do("POST", "/api/auth/reset", map[string]string{"token": link, "password": "un autre mot de passe"}), 204, "")
	want(t, c.do("GET", "/api/auth/me", nil), 401, "unauthorized")
	want(t, w.client().do("POST", "/api/auth/reset", map[string]string{"token": link, "password": "encore un autre mot"}), 400, "token_invalid")
	want(t, c.do("POST", "/api/auth/login", map[string]string{"email": "karim@atlas-conseil.dz", "password": "un mot de passe long"}), 401, "credentials")
	want(t, c.do("POST", "/api/auth/login", map[string]string{"email": "karim@atlas-conseil.dz", "password": "un autre mot de passe"}), 200, "")
	want(t, c.do("POST", "/api/auth/forgot", map[string]string{"email": "karim@atlas-conseil.dz"}), 204, "")
	w.pass(61 * time.Minute)
	expired := w.mail.token(t, "karim@atlas-conseil.dz")
	want(t, w.client().do("POST", "/api/auth/reset", map[string]string{"token": expired, "password": "encore un autre mot"}), 400, "token_expired")

	// changing the password asks for the current one, and closes the other sessions
	other := w.client()
	want(t, other.do("POST", "/api/auth/login", map[string]string{"email": "karim@atlas-conseil.dz", "password": "un autre mot de passe"}), 200, "")
	want(t, c.do("POST", "/api/account/password", map[string]string{"current": "pas le bon", "next": "un troisième mot de passe"}), 400, "credentials")
	want(t, c.do("POST", "/api/account/password", map[string]string{"current": "un autre mot de passe", "next": "court"}), 400, "invalid")
	want(t, c.do("POST", "/api/account/password", map[string]string{"current": "un autre mot de passe", "next": "un troisième mot de passe"}), 204, "")
	want(t, c.do("GET", "/api/auth/me", nil), 200, "")
	want(t, other.do("GET", "/api/auth/me", nil), 401, "unauthorized")

	// a refusal says why, and the file can be corrected and submitted again
	admin := w.admin()
	want(t, c.do("PUT", "/api/organisation", map[string]any{"name": "SARL Atlas Conseil", "identifiers": []map[string]string{{"scheme": "dz:nif", "value": "000016000000001"}}}), 200, "")
	want(t, c.send("POST", "/api/organisation/documents?kind=rc", pdf, nil), 201, "")
	var org Organisation
	want(t, c.do("POST", "/api/organisation/submit", nil), 200, "").json(t, &org)
	want(t, admin.do("POST", "/api/admin/organisations/"+itoa(org.ID)+"/refuse", map[string]string{"reason": " "}), 400, "invalid")
	want(t, admin.do("POST", "/api/admin/organisations/"+itoa(org.ID)+"/close", map[string]string{"closedOn": "2027-01-01"}), 409, "conflict")
	want(t, admin.do("POST", "/api/admin/organisations/"+itoa(org.ID)+"/refuse", map[string]string{"reason": "Le registre du commerce est illisible."}), 200, "").json(t, &org)
	if org.Status != "refused" || org.ReviewNote != "Le registre du commerce est illisible." {
		t.Fatalf("refused: %+v", org)
	}
	w.mail.last(t, "karim@atlas-conseil.dz", "Le registre du commerce est illisible.")
	want(t, c.do("PUT", "/api/organisation", map[string]any{"name": "SARL Atlas Conseil", "identifiers": []map[string]string{{"scheme": "dz:nif", "value": "000016000000001"}}}), 200, "")
	want(t, c.do("POST", "/api/organisation/submit", nil), 200, "").json(t, &org)
	if org.Status != "in_review" || org.ReviewNote != "" {
		t.Fatalf("submitted again: %+v", org)
	}

	// a number another organisation of the directory holds cannot be claimed, at any step
	want(t, admin.do("POST", "/api/admin/organisations/"+itoa(org.ID)+"/validate", map[string]string{"verification": "in_person"}), 200, "")
	field(func(b map[string]any) { person(b)["email"] = "autre@numidia.dz" }, "identifier_taken", "organisation.identifiers")
	rival := w.join("EURL Numidia Tech", "autre@numidia.dz", "000031000000002")
	want(t, rival.do("PUT", "/api/organisation", map[string]any{"name": "EURL Numidia Tech", "identifiers": []map[string]string{{"scheme": "dz:nif", "value": "0000 16000000001"}}}), 409, "identifier_taken")
}

// The proof of possession: what a key that is not held, or a proof of something else, comes to.
func TestProofOfPossession(t *testing.T) {
	w := newWorld(t, Limits{})
	admin := w.admin()
	a := w.member(admin, "SARL Atlas Conseil", "karim@atlas-conseil.dz", "000016000000001")
	b := w.member(admin, "EURL Numidia Tech", "sofiane@numidia.dz", "000031000000002")
	ed, other := newEd25519(t), newEd25519(t)

	// a private key is refused, and so is what is not a key of the two kinds
	private := map[string]any{"kty": "OKP", "crv": "Ed25519", "x": ed.jwk.X, "d": "c2VjcmV0"}
	if r := want(t, a.do("POST", "/api/keys", map[string]any{"jwk": private, "label": ""}), 400, "invalid"); r.errorMember("field") != "jwk" {
		t.Fatalf("private key: %s", r.raw)
	}
	for _, bad := range []any{
		map[string]any{"kty": "RSA", "n": "AQAB", "e": "AQAB"},
		map[string]any{"kty": "OKP", "crv": "X25519", "x": ed.jwk.X},
		map[string]any{"kty": "OKP", "crv": "Ed25519", "x": "dG9vLXNob3J0"},
		map[string]any{"kty": "EC", "crv": "P-256", "x": ed.jwk.X, "y": ed.jwk.X}, // not a point of the curve
		"not an object",
	} {
		want(t, a.do("POST", "/api/keys", map[string]any{"jwk": bad, "label": ""}), 400, "invalid")
	}

	key := a.deposit(ed)
	prove := func(proof string) reply {
		return a.do("POST", "/api/keys/"+itoa(key.ID)+"/prove", map[string]string{"proof": proof})
	}
	std := func() map[string]any {
		return map[string]any{"alg": "EdDSA", "typ": jose.TypProof, "kid": key.Kid}
	}
	with := func(name string, value any) map[string]any {
		h := std()
		h[name] = value
		return h
	}
	challenge := *key.Challenge
	// signed with another key, under the name of this one
	want(t, prove(other.proof(challenge, std())), 400, "proof_invalid")
	// the header: another type, no algorithm, the algorithm of another kind of key, another key, a key brought along
	want(t, prove(ed.proof(challenge, with("typ", "JWT"))), 400, "proof_invalid")
	want(t, prove(ed.proof(challenge, with("alg", "none"))), 400, "proof_invalid")
	want(t, prove(ed.proof(challenge, with("alg", "ES256"))), 400, "proof_invalid")
	want(t, prove(ed.proof(challenge, with("kid", other.jwk.Thumbprint()))), 400, "proof_invalid")
	want(t, prove(other.proof(challenge, with("jwk", other.jwk))), 400, "proof_invalid")
	want(t, prove(ed.proof(challenge, with("crit", []string{"exp"}))), 400, "proof_invalid")
	// the right key signing something else, or the challenge of another organisation
	want(t, prove(ed.proof(challenge+" ", nil)), 400, "proof_invalid")
	want(t, prove(ed.proof(strings.Replace(challenge, ":"+itoa(a.id)+":", ":"+itoa(b.id)+":", 1), nil)), 400, "proof_invalid")
	// not a JWS, or one whose signature was cut
	want(t, prove("not a proof"), 400, "proof_invalid")
	good := ed.proof(challenge, nil)
	want(t, prove(good[:len(good)-4]), 400, "proof_invalid")
	// the organisation of another account cannot prove this deposit, nor see it
	want(t, b.do("POST", "/api/keys/"+itoa(key.ID)+"/prove", map[string]string{"proof": good}), 404, "not_found")

	// a challenge lives half an hour: after it, a good proof is told to start again, with a new challenge
	w.pass(31 * time.Minute)
	late := want(t, prove(good), 400, "challenge_expired")
	renewed, _ := late.errorMember("challenge").(string)
	if renewed == "" || renewed == challenge || !strings.HasPrefix(renewed, "aos-directory-proof:v1:directory.example.dz:"+itoa(a.id)+":"+key.Kid+":") {
		t.Fatalf("renewed challenge: %q", renewed)
	}
	want(t, prove(good), 400, "proof_invalid") // the old challenge is no longer the one to sign
	want(t, prove(ed.proof(renewed, nil)), 200, "")

	// a key whose possession was proved is its holder's: nobody deposits it again
	want(t, b.do("POST", "/api/keys", map[string]any{"jwk": ed.jwk, "label": ""}), 409, "key_exists")
	want(t, a.do("POST", "/api/keys", map[string]any{"jwk": ed.jwk, "label": ""}), 409, "key_exists")

	// but a deposit never proved keeps nobody out: B deposits a key it does not hold, A proves it holds it
	p256 := newP256(t)
	squat := b.deposit(p256)
	mine := a.publish(p256)
	if mine.Status != "active" {
		t.Fatalf("the holder could not publish its key: %+v", mine)
	}
	// B's deposit is now of a key that belongs to A: even a real signature would not publish it under B
	want(t, b.do("POST", "/api/keys/"+itoa(squat.ID)+"/prove", map[string]string{"proof": p256.proof(*squat.Challenge, nil)}), 409, "key_exists")
	want(t, b.do("DELETE", "/api/keys/"+itoa(squat.ID), nil), 204, "")

	// a challenge that ran out while nobody looked is replaced when the keys are read
	stale := a.deposit(newEd25519(t))
	w.pass(45 * time.Minute)
	var keys []Key
	want(t, a.do("GET", "/api/keys", nil), 200, "").json(t, &keys)
	if keys[0].ID != stale.ID || *keys[0].Challenge == *stale.Challenge || keys[0].Status != "pending_proof" {
		t.Fatalf("stale challenge not renewed: %+v", keys[0])
	}
}

// The answers of the protocol are sealed, and the public log is a chain.
func TestSealedAnswersAndLog(t *testing.T) {
	w := newWorld(t, Limits{})
	admin := w.admin()
	a := w.member(admin, "SARL Atlas Conseil", "karim@atlas-conseil.dz", "000016000000001")
	k1 := a.publish(newEd25519(t))
	want(t, a.do("POST", "/api/keys/"+itoa(k1.ID)+"/revoke", map[string]string{"reason": "error", "code": a.code()}), 200, "")
	w.member(admin, "EURL Numidia <Tech> & Cie", "sofiane@numidia.dz", "000031000000002")

	anyone := w.client()
	var sealed jose.Sealed
	want(t, anyone.do("GET", "/keys/"+k1.Kid+".json", nil), 200, "").json(t, &sealed)
	if _, err := jose.Open(sealed, w.signer.Public); err != nil {
		t.Fatalf("a sealed answer does not open: %v", err)
	}
	// one letter of the payload changed: the seal no longer holds
	payload, _ := base64.RawURLEncoding.DecodeString(sealed.Payload)
	forged := sealed
	forged.Payload = base64.RawURLEncoding.EncodeToString(bytes.Replace(payload, []byte("Atlas"), []byte("Atlus"), 1))
	if _, err := jose.Open(forged, w.signer.Public); err == nil {
		t.Fatal("a tampered payload still opens")
	}
	// sealed by another key that calls itself the directory
	seed, _ := jose.NewSeed()
	impostor, _ := jose.NewSigner(seed)
	if _, err := jose.Open(impostor.Seal(payload), w.signer.Public); err == nil {
		t.Fatal("an answer sealed by another key opens")
	}

	var log struct {
		Size    int
		Head    string
		Entries []json.RawMessage
	}
	w.unsealed(want(t, anyone.do("GET", "/log.json", nil), 200, ""), &log)
	if log.Size != 4 || len(log.Entries) != 4 {
		t.Fatalf("log: %d entries, size %d", len(log.Entries), log.Size)
	}
	if head, err := chain(log.Entries); err != nil || head != log.Head {
		t.Fatalf("the chain does not verify: %v (head %s, said %s)", err, head, log.Head)
	}
	kinds := []string{}
	for _, raw := range log.Entries {
		var e struct{ Kind string }
		_ = json.Unmarshal(raw, &e)
		kinds = append(kinds, e.Kind)
	}
	if strings.Join(kinds, " ") != "holder-validated key-registered key-revoked holder-validated" {
		t.Fatalf("kinds: %v", kinds)
	}
	// a name with < > & is written as it is, so that a verifier in any language hashes the same bytes
	if !bytes.Contains(log.Entries[3], []byte(`"EURL Numidia <Tech> & Cie"`)) {
		t.Fatalf("entry: %s", log.Entries[3])
	}
	// an entry altered, an entry removed, two entries swapped: the chain says so
	altered := append([]json.RawMessage{}, log.Entries...)
	altered[1] = json.RawMessage(bytes.Replace(altered[1], []byte("key-registered"), []byte("key-closed....."), 1))
	if _, err := chain(altered); err == nil {
		t.Fatal("an altered entry passes")
	}
	if _, err := chain(append(append([]json.RawMessage{}, log.Entries[:1]...), log.Entries[2:]...)); err == nil {
		t.Fatal("a missing entry passes")
	}
	if _, err := chain([]json.RawMessage{log.Entries[0], log.Entries[2], log.Entries[1], log.Entries[3]}); err == nil {
		t.Fatal("swapped entries pass")
	}
	// the log is read from a place on
	var tail struct{ Entries []json.RawMessage }
	w.unsealed(want(t, anyone.do("GET", "/log.json?after=3", nil), 200, ""), &tail)
	if len(tail.Entries) != 1 {
		t.Fatalf("after 3: %d entries", len(tail.Entries))
	}
}

// chain checks the public log as a verifier does: each entry hashes to its
// own hash, and names the hash of the one before. It returns the head.
func chain(entries []json.RawMessage) (string, error) {
	var previous *string
	for i, raw := range entries {
		at := bytes.LastIndex(raw, []byte(`,"hash":"`))
		if at < 0 {
			return "", errAt(i, "no hash")
		}
		var e struct {
			Seq      int64
			Previous *string
			Hash     string
		}
		if err := json.Unmarshal(raw, &e); err != nil {
			return "", err
		}
		if hashOf(append(append([]byte{}, raw[:at]...), '}')) != e.Hash {
			return "", errAt(i, "the entry does not hash to its hash")
		}
		if e.Seq != int64(i+1) || (previous == nil) != (e.Previous == nil) || (previous != nil && *previous != *e.Previous) {
			return "", errAt(i, "the entry does not follow the one before")
		}
		hash := e.Hash
		previous = &hash
	}
	if previous == nil {
		return "", nil
	}
	return *previous, nil
}

type chainError string

func (e chainError) Error() string { return string(e) }
func errAt(i int, why string) error {
	return chainError("entry " + itoa(int64(i+1)) + ": " + why)
}

// One organisation sees nothing of another; an administrator's session opens
// no route of the organisations, and the reverse.
func TestIsolation(t *testing.T) {
	w := newWorld(t, Limits{})
	admin := w.admin()
	a := w.join("SARL Atlas Conseil", "karim@atlas-conseil.dz", "000016000000001")
	var doc Document
	want(t, a.send("POST", "/api/organisation/documents?kind=rc", pdf, nil), 201, "").json(t, &doc)
	b := w.member(admin, "EURL Numidia Tech", "sofiane@numidia.dz", "000031000000002")
	want(t, b.do("GET", "/api/organisation/documents/"+itoa(doc.ID)+"/file", nil), 404, "not_found")
	want(t, b.do("DELETE", "/api/organisation/documents/"+itoa(doc.ID), nil), 404, "not_found")

	want(t, a.do("POST", "/api/organisation/submit", nil), 200, "")
	want(t, admin.do("POST", "/api/admin/organisations/"+itoa(a.id)+"/validate", map[string]string{"verification": "documents"}), 200, "")
	a.secure()
	key := a.publish(newEd25519(t))
	want(t, b.do("POST", "/api/keys/"+itoa(key.ID)+"/close", map[string]string{"code": b.code()}), 404, "not_found")
	want(t, b.do("POST", "/api/keys/"+itoa(key.ID)+"/revoke", map[string]string{"reason": "compromised", "code": b.code()}), 404, "not_found")
	want(t, b.do("DELETE", "/api/keys/"+itoa(key.ID), nil), 404, "not_found")
	var mine []Key
	want(t, b.do("GET", "/api/keys", nil), 200, "").json(t, &mine)
	if len(mine) != 0 {
		t.Fatalf("B sees keys of A: %+v", mine)
	}

	// the two kinds of session never mix
	want(t, a.do("GET", "/api/admin/me", nil), 401, "unauthorized")
	want(t, a.do("GET", "/api/admin/organisations", nil), 401, "unauthorized")
	want(t, a.do("POST", "/api/admin/organisations/"+itoa(b.id)+"/close", map[string]string{"closedOn": "2027-01-01"}), 401, "unauthorized")
	want(t, a.do("GET", "/api/admin/documents/"+itoa(doc.ID)+"/file", nil), 401, "unauthorized")
	want(t, admin.do("GET", "/api/auth/me", nil), 401, "unauthorized")
	want(t, admin.do("GET", "/api/organisation", nil), 401, "unauthorized")
	want(t, admin.do("GET", "/api/keys", nil), 401, "unauthorized")
	// the cookie of a user presented as the cookie of an administrator
	spoof := w.client()
	spoof.cookies[adminCookie] = a.cookies[userCookie]
	want(t, spoof.do("GET", "/api/admin/me", nil), 401, "unauthorized")

	// signing out closes the session on the server, not only in the browser
	old := a.cookies[userCookie]
	want(t, a.do("POST", "/api/auth/logout", nil), 204, "")
	ghost := w.client()
	ghost.cookies[userCookie] = old
	want(t, ghost.do("GET", "/api/auth/me", nil), 401, "unauthorized")
	// a session ends by itself after a week
	want(t, b.do("GET", "/api/auth/me", nil), 200, "")
	w.pass(8 * 24 * time.Hour)
	want(t, b.do("GET", "/api/auth/me", nil), 401, "unauthorized")
	want(t, admin.do("GET", "/api/admin/me", nil), 401, "unauthorized")
}

// Attempts are counted: per address and visitor for a sign-in, per visitor for a sign-up, per address for an e-mail.
func TestRateLimiting(t *testing.T) {
	w := newWorld(t, Limits{Login: 3, Signup: 2, Mail: 2})
	c := w.client()
	login := map[string]string{"email": "karim@atlas-conseil.dz", "password": "pas le bon mot"}
	for i := 0; i < 3; i++ {
		want(t, c.do("POST", "/api/auth/login", login), 401, "credentials")
	}
	want(t, c.do("POST", "/api/auth/login", login), 429, "rate_limited")
	// another address is counted apart, and the window passes
	want(t, c.do("POST", "/api/auth/login", map[string]string{"email": "autre@atlas-conseil.dz", "password": "x"}), 401, "credentials")
	w.pass(16 * time.Minute)
	want(t, c.do("POST", "/api/auth/login", login), 401, "credentials")

	want(t, c.do("POST", "/api/auth/signup", signupBody("A SARL", "a@exemple.dz", "1")), 201, "")
	want(t, c.do("POST", "/api/auth/signup", signupBody("B SARL", "b@exemple.dz", "2")), 201, "")
	want(t, c.do("POST", "/api/auth/signup", signupBody("C SARL", "c@exemple.dz", "3")), 429, "rate_limited")

	for i := 0; i < 2; i++ {
		want(t, c.do("POST", "/api/auth/forgot", map[string]string{"email": "a@exemple.dz"}), 204, "")
	}
	want(t, c.do("POST", "/api/auth/forgot", map[string]string{"email": "a@exemple.dz"}), 429, "rate_limited")
	want(t, c.do("POST", "/api/auth/resend", map[string]string{"email": "a@exemple.dz"}), 429, "rate_limited")

	admin := map[string]string{"email": "admin@directory.example.dz", "password": "pas le bon mot"}
	for i := 0; i < 3; i++ {
		want(t, c.do("POST", "/api/admin/login", admin), 401, "credentials")
	}
	want(t, c.do("POST", "/api/admin/login", admin), 429, "rate_limited")
}

// Whoever finds a session open does not guess the code of the second factor.
func TestCodeGuessing(t *testing.T) {
	w := newWorld(t, Limits{Login: 4, Signup: 100, Mail: 100})
	a := w.member(w.admin(), "SARL Atlas Conseil", "karim@atlas-conseil.dz", "000016000000001")
	key := a.publish(newEd25519(t))
	// the set-up of the second factor took one attempt of the four
	for i := 0; i < 3; i++ {
		want(t, a.do("POST", "/api/keys/"+itoa(key.ID)+"/revoke", map[string]string{"reason": "compromised", "code": "000000"}), 400, "totp_invalid")
	}
	// from the next one on, even the right code waits
	want(t, a.do("POST", "/api/keys/"+itoa(key.ID)+"/revoke", map[string]string{"reason": "compromised", "code": a.code()}), 429, "rate_limited")
	want(t, a.do("POST", "/api/account/totp/disable", map[string]string{"password": a.password, "code": "000000"}), 429, "rate_limited")
	w.pass(16 * time.Minute)
	want(t, a.do("POST", "/api/keys/"+itoa(key.ID)+"/revoke", map[string]string{"reason": "compromised", "code": a.code()}), 200, "")
}

// A sign-up never confirmed frees its address and its number once its link is dead.
func TestAbandonedSignup(t *testing.T) {
	w := newWorld(t, Limits{})
	c := w.client()
	want(t, c.do("POST", "/api/auth/signup", signupBody("SARL Atlas Conseil", "karim@atlas-conseil.dz", "000016000000001")), 201, "")
	want(t, c.do("POST", "/api/auth/signup", signupBody("SARL Atlas Conseil", "karim@atlas-conseil.dz", "000016000000001")), 409, "email_taken")
	w.pass(49 * time.Hour)
	want(t, c.do("POST", "/api/auth/signup", signupBody("SARL Atlas Conseil", "karim@atlas-conseil.dz", "000016000000001")), 201, "")
}

// One binary runs the whole site: the files of the web application, its page
// for every address it routes itself, and never a file from outside its folder.
func TestWebApplication(t *testing.T) {
	w := newWorld(t, Limits{})
	c := w.client()
	// not built: an address that is not of the API says so in JSON
	want(t, c.do("GET", "/directory", nil), 404, "not_found")

	dir := t.TempDir()
	web := filepath.Join(dir, "dist")
	if err := os.MkdirAll(filepath.Join(web, "assets"), 0o755); err != nil {
		t.Fatal(err)
	}
	_ = os.WriteFile(filepath.Join(web, "index.html"), []byte("<!doctype html><title>AOS</title>"), 0o644)
	_ = os.WriteFile(filepath.Join(web, "assets", "app.js"), []byte("console.log(1)"), 0o644)
	_ = os.WriteFile(filepath.Join(dir, "secret.txt"), []byte("outside"), 0o644)
	w.srv.WebDir = web

	for _, path := range []string{"/", "/directory", "/account/keys", "/keys", "/confirm?token=abc"} {
		r := c.do("GET", path, nil)
		if r.status != 200 || !strings.Contains(string(r.raw), "<title>AOS</title>") || r.header.Get("Cache-Control") != "no-cache" {
			t.Errorf("%s: %d %.60s", path, r.status, r.raw)
		}
	}
	if r := c.do("GET", "/assets/app.js", nil); r.status != 200 || string(r.raw) != "console.log(1)" || !strings.Contains(r.header.Get("Cache-Control"), "immutable") {
		t.Errorf("asset: %d %s", r.status, r.raw)
	}
	for _, path := range []string{"/../secret.txt", "/assets/../../secret.txt", "/%2e%2e/secret.txt", "/..%5csecret.txt"} {
		if r := c.do("GET", path, nil); strings.Contains(string(r.raw), "outside") {
			t.Errorf("%s leaves the folder of the web application", path)
		}
	}
	// the API and the protocol are still themselves
	want(t, c.do("GET", "/api/nothing-here", nil), 404, "not_found")
	want(t, c.do("GET", "/keys/unknown.json", nil), 404, "not_found")
	want(t, c.do("POST", "/directory", nil), 404, "not_found")
	if r := c.do("GET", "/api/meta", nil); r.header.Get("X-Content-Type-Options") != "nosniff" || r.header.Get("X-Frame-Options") != "DENY" || r.header.Get("Cache-Control") != "no-store" || r.header.Get("Strict-Transport-Security") == "" {
		t.Errorf("guards of an answer of the API: %v", r.header)
	}
}
