// Package vault keeps what the directory must not store in the clear: the
// supporting documents of the organisations, the private key of the directory
// itself, and the secrets of the second factor.
//
// Everything is sealed with AES-256-GCM under one key of the server
// (DATA_KEY). A seal is bound to what the data is: a document moved under
// another name, or a secret copied to another account, does not open.
package vault

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// ErrNotFound is returned for a file that is not in the vault.
var ErrNotFound = errors.New("file not found in the vault")

type Vault struct {
	dir  string
	aead cipher.AEAD
}

// keyFile is where a key is kept when the server was given none: beside the
// data, which protects it from nothing but a careless copy. A deployment sets
// DATA_KEY and keeps it apart.
const keyFile = "vault.key"

// Open opens the vault of a directory, creating it when needed. key is the
// 32-byte key in base64 (DATA_KEY); when empty, a key kept in the directory is
// used, created on first use. generated tells that such a key is in use.
func Open(dir, key string) (v *Vault, generated bool, err error) {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return nil, false, err
	}
	var raw []byte
	if key = strings.TrimSpace(key); key != "" {
		if raw, err = base64.StdEncoding.DecodeString(key); err != nil || len(raw) != 32 {
			return nil, false, errors.New("DATA_KEY must be 32 bytes in base64")
		}
	} else {
		generated = true
		path := filepath.Join(dir, keyFile)
		text, readErr := os.ReadFile(path)
		switch {
		case readErr == nil:
			if raw, err = base64.StdEncoding.DecodeString(strings.TrimSpace(string(text))); err != nil || len(raw) != 32 {
				return nil, false, fmt.Errorf("%s does not hold a 32-byte key", path)
			}
		case errors.Is(readErr, os.ErrNotExist):
			raw = make([]byte, 32)
			if _, err = rand.Read(raw); err != nil {
				return nil, false, err
			}
			if err = os.WriteFile(path, []byte(base64.StdEncoding.EncodeToString(raw)+"\n"), 0o600); err != nil {
				return nil, false, err
			}
		default:
			return nil, false, readErr
		}
	}
	block, err := aes.NewCipher(raw)
	if err != nil {
		return nil, false, err
	}
	aead, err := cipher.NewGCM(block)
	if err != nil {
		return nil, false, err
	}
	return &Vault{dir: dir, aead: aead}, generated, nil
}

// Seal encrypts a small value (a secret kept in the database). bound says what
// the value is and whose: the same words must be given to open it.
func (v *Vault) Seal(bound string, data []byte) ([]byte, error) {
	nonce := make([]byte, v.aead.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return nil, err
	}
	return v.aead.Seal(nonce, nonce, data, []byte("aos-directory:"+bound)), nil
}

// Unseal opens a value sealed with the same bound.
func (v *Vault) Unseal(bound string, sealed []byte) ([]byte, error) {
	n := v.aead.NonceSize()
	if len(sealed) < n {
		return nil, errors.New("vault: value too short")
	}
	return v.aead.Open(nil, sealed[:n], sealed[n:], []byte("aos-directory:"+bound))
}

// name is a file of the vault: lower-case letters, digits, dashes and slashes
// chosen by the server, never by a visitor.
func (v *Vault) path(name string) string {
	return filepath.Join(v.dir, filepath.FromSlash(name)+".bin")
}

// Put seals a file under a name.
func (v *Vault) Put(name string, data []byte) error {
	sealed, err := v.Seal("file:"+name, data)
	if err != nil {
		return err
	}
	path := v.path(name)
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return err
	}
	// written beside, then moved: a file is whole or absent
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, sealed, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, path)
}

// Get opens a file. One that was tampered with, or moved from another name,
// does not open.
func (v *Vault) Get(name string) ([]byte, error) {
	sealed, err := os.ReadFile(v.path(name))
	if errors.Is(err, os.ErrNotExist) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return v.Unseal("file:"+name, sealed)
}

// Remove deletes a file; one that is already gone is not an error.
func (v *Vault) Remove(name string) error {
	err := os.Remove(v.path(name))
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	return err
}
