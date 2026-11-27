package api

import (
	"bytes"
	"context"
	"errors"
	"io"
	"net/http"
	"net/url"
	"path"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"

	"aosdirectory/internal/vault"
)

// The organisation of the signed-in user: its profile, its supporting
// documents, and its submission to the directory.

const (
	maxDocument  = 5 << 20
	maxDocuments = 12
)

// editable says whether an organisation may still change what it declared: it
// may until it submits, and again after a refusal.
func editable(status string) bool { return status == "incomplete" || status == "refused" }

var errLocked = fault(http.StatusConflict, "locked", "the file of the organisation is with the directory: it cannot be changed now")

func (s *Server) organisation(w http.ResponseWriter, r *http.Request, u User) {
	ctx := r.Context()
	org, err := loadOrganisation(ctx, s.Pool, u.organisation, false)
	if err != nil {
		fail(w, err)
		return
	}
	docs, err := documentsOf(ctx, s.Pool, org.ID)
	if err != nil {
		fail(w, err)
		return
	}
	var activeKey bool
	if err := s.Pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM keys WHERE organisation_id = $1 AND status = 'active')`, org.ID).Scan(&activeKey); err != nil {
		fail(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"organisation": org,
		"documents":    docs,
		"steps": map[string]bool{
			"emailConfirmed":    u.EmailConfirmed,
			"profileComplete":   hasOfficial(org.Identifiers),
			"documentsProvided": len(docs) > 0,
			"submitted":         org.Status == "in_review" || org.Status == "validated" || org.Status == "closed",
			"validated":         org.Status == "validated" || org.Status == "closed",
			"totpEnabled":       u.TotpEnabled,
			"hasActiveKey":      activeKey,
		},
	})
}

func (s *Server) saveOrganisation(w http.ResponseWriter, r *http.Request, u User) {
	var form organisationForm
	if err := decode(w, r, &form); err != nil {
		fail(w, err)
		return
	}
	if bad := form.clean(""); bad != nil {
		fail(w, bad)
		return
	}
	ctx := r.Context()
	var org Organisation
	err := pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
		current, err := loadOrganisation(ctx, tx, u.organisation, true)
		if err != nil {
			return err
		}
		if !editable(current.Status) {
			return errLocked
		}
		held, err := identifierHeld(ctx, tx, current.ID, form.Identifiers)
		if err != nil {
			return err
		}
		if held {
			return fault(http.StatusConflict, "identifier_taken", "an organisation of the directory already holds one of these identifiers").with("field", "identifiers")
		}
		if _, err := tx.Exec(ctx, `UPDATE organisations SET name = $2, legal_form = $3, wilaya = $4, address = $5, website = $6 WHERE id = $1`,
			current.ID, form.Name, form.LegalForm, form.Wilaya, form.Address, form.Website); err != nil {
			return err
		}
		if err := saveIdentifiers(ctx, tx, current.ID, form.Identifiers); err != nil {
			return err
		}
		org, err = loadOrganisation(ctx, tx, current.ID, false)
		return err
	})
	if err != nil {
		fail(w, err)
		return
	}
	writeJSON(w, http.StatusOK, org)
}

// ---- supporting documents ----------------------------------------------------------------

var documentKinds = map[string]bool{"rc": true, "nif": true, "nis": true, "statutes": true, "mandate": true, "other": true}

// sniff says what a file really is, from its first bytes: the type a browser
// announces is not believed.
func sniff(data []byte) string {
	switch {
	case bytes.HasPrefix(data, []byte("%PDF-")):
		return "application/pdf"
	case bytes.HasPrefix(data, []byte("\x89PNG\r\n\x1a\n")):
		return "image/png"
	case bytes.HasPrefix(data, []byte("\xff\xd8\xff")):
		return "image/jpeg"
	}
	return ""
}

// fileName is the name a document is shown under: the last part of what the
// browser sent, without anything a path or a header could be made of.
func fileName(header string) string {
	name, err := url.QueryUnescape(header)
	if err != nil {
		name = ""
	}
	name = path.Base(strings.ReplaceAll(name, "\\", "/"))
	var b strings.Builder
	for _, r := range name {
		if r < 0x20 || r == 0x7f || strings.ContainsRune(`"<>:|?*`, r) {
			continue
		}
		b.WriteRune(r)
	}
	name = strings.TrimSpace(b.String())
	if name == "" || name == "." || name == "/" {
		return "document"
	}
	if runes := []rune(name); len(runes) > 120 {
		name = string(runes[len(runes)-120:])
	}
	return name
}

func (s *Server) addDocument(w http.ResponseWriter, r *http.Request, u User) {
	kind := r.URL.Query().Get("kind")
	if !documentKinds[kind] {
		fail(w, invalid("kind", "the kind of a document is rc, nif, nis, statutes, mandate or other"))
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, maxDocument)
	data, err := io.ReadAll(r.Body)
	if err != nil {
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			fail(w, fault(http.StatusRequestEntityTooLarge, "too_large", "a document weighs 5 MB at most"))
			return
		}
		fail(w, invalid("file", "the file could not be read"))
		return
	}
	media := sniff(data)
	if media == "" {
		fail(w, invalid("file", "a document is a PDF, a PNG or a JPEG"))
		return
	}
	name := fileName(r.Header.Get("X-File-Name"))
	ctx := r.Context()
	var doc Document
	err = pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
		org, err := loadOrganisation(ctx, tx, u.organisation, true)
		if err != nil {
			return err
		}
		if !editable(org.Status) {
			return errLocked
		}
		var count int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM documents WHERE organisation_id = $1`, org.ID).Scan(&count); err != nil {
			return err
		}
		if count >= maxDocuments {
			return fault(http.StatusConflict, "conflict", "an organisation gives 12 documents at most")
		}
		if err := tx.QueryRow(ctx, `INSERT INTO documents (organisation_id, kind, filename, media_type, size, uploaded_at) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
			org.ID, kind, name, media, len(data), s.now()).Scan(&doc.ID); err != nil {
			return err
		}
		doc.Kind, doc.Filename, doc.MediaType, doc.Size, doc.UploadedAt = kind, name, media, len(data), stamp(s.now())
		if err := writeJournal(ctx, tx, actor{kind: "user", id: u.ID, name: u.FullName}, org.ID, org.Name, "document-added", map[string]any{"kind": kind}); err != nil {
			return err
		}
		// the file is written last: if it fails, the record is rolled back with it
		return s.Vault.Put(documentName(org.ID, doc.ID), data)
	})
	if err != nil {
		fail(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, doc)
}

// serveDocument sends a document back as a file that can do nothing: it is not
// interpreted as anything but its own type, runs no script, and is not kept.
func (s *Server) serveDocument(ctx context.Context, w http.ResponseWriter, organisation int64, d Document) {
	data, err := s.Vault.Get(documentName(organisation, d.ID))
	if errors.Is(err, vault.ErrNotFound) {
		fail(w, errNotFound)
		return
	}
	if err != nil {
		fail(w, err)
		return
	}
	h := w.Header()
	h.Set("Content-Type", d.MediaType)
	h.Set("Content-Length", strconv.Itoa(len(data)))
	h.Set("Content-Disposition", "inline; filename*=UTF-8''"+url.PathEscape(d.Filename))
	h.Set("Content-Security-Policy", "sandbox; default-src 'none'")
	h.Set("Cache-Control", "no-store")
	_, _ = w.Write(data)
}

func documentOf(ctx context.Context, q querier, id int64) (Document, int64, error) {
	var d Document
	var org int64
	err := q.QueryRow(ctx, `SELECT id, organisation_id, kind, filename, media_type, size FROM documents WHERE id = $1`, id).Scan(&d.ID, &org, &d.Kind, &d.Filename, &d.MediaType, &d.Size)
	if errors.Is(err, pgx.ErrNoRows) {
		return d, 0, errNotFound
	}
	return d, org, err
}

func pathID(r *http.Request) (int64, error) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		return 0, errNotFound
	}
	return id, nil
}

func (s *Server) documentFile(w http.ResponseWriter, r *http.Request, u User) {
	id, err := pathID(r)
	if err != nil {
		fail(w, err)
		return
	}
	d, org, err := documentOf(r.Context(), s.Pool, id)
	// a document of another organisation does not exist for this one
	if err == nil && org != u.organisation {
		err = errNotFound
	}
	if err != nil {
		fail(w, err)
		return
	}
	s.serveDocument(r.Context(), w, org, d)
}

func (s *Server) removeDocument(w http.ResponseWriter, r *http.Request, u User) {
	id, err := pathID(r)
	if err != nil {
		fail(w, err)
		return
	}
	ctx := r.Context()
	err = pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
		org, err := loadOrganisation(ctx, tx, u.organisation, true)
		if err != nil {
			return err
		}
		d, owner, err := documentOf(ctx, tx, id)
		if err == nil && owner != org.ID {
			err = errNotFound
		}
		if err != nil {
			return err
		}
		if !editable(org.Status) {
			return errLocked
		}
		if _, err := tx.Exec(ctx, `DELETE FROM documents WHERE id = $1`, id); err != nil {
			return err
		}
		return writeJournal(ctx, tx, actor{kind: "user", id: u.ID, name: u.FullName}, org.ID, org.Name, "document-removed", map[string]any{"kind": d.Kind})
	})
	if err != nil {
		fail(w, err)
		return
	}
	// removed once the record is gone: a file without a record is read by nobody
	if err := s.Vault.Remove(documentName(u.organisation, id)); err != nil {
		fail(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// ---- submission --------------------------------------------------------------------------

func (s *Server) submit(w http.ResponseWriter, r *http.Request, u User) {
	ctx := r.Context()
	var org Organisation
	err := pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
		current, err := loadOrganisation(ctx, tx, u.organisation, true)
		if err != nil {
			return err
		}
		if !editable(current.Status) {
			return errLocked
		}
		var docs int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM documents WHERE organisation_id = $1`, current.ID).Scan(&docs); err != nil {
			return err
		}
		missing := []string{}
		if !hasOfficial(current.Identifiers) {
			missing = append(missing, "identifiers")
		}
		if docs == 0 {
			missing = append(missing, "documents")
		}
		if len(missing) > 0 {
			return fault(http.StatusConflict, "incomplete", "the file lacks what the directory needs to review it").with("missing", missing)
		}
		held, err := identifierHeld(ctx, tx, current.ID, current.Identifiers)
		if err != nil {
			return err
		}
		if held {
			return fault(http.StatusConflict, "identifier_taken", "an organisation of the directory already holds one of these identifiers").with("field", "identifiers")
		}
		if _, err := tx.Exec(ctx, `UPDATE organisations SET status = 'in_review', submitted_at = $2, review_note = '' WHERE id = $1`, current.ID, s.now()); err != nil {
			return err
		}
		if err := writeJournal(ctx, tx, actor{kind: "user", id: u.ID, name: u.FullName}, current.ID, current.Name, "organisation-submitted", nil); err != nil {
			return err
		}
		org, err = loadOrganisation(ctx, tx, current.ID, false)
		return err
	})
	if err != nil {
		fail(w, err)
		return
	}
	writeJSON(w, http.StatusOK, org)
}
