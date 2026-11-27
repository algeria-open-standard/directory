// Package jose is the little of JWS and JWK the directory needs: reading a
// public key an organisation deposits, checking the proof that it holds the
// private one, and sealing its own answers.
//
// Two algorithms are allowed, as in the standard (spec/seal.md, 3.2): EdDSA
// with Ed25519 and ES256. The list is closed: an algorithm is never taken from
// what a request says without being checked against the key.
package jose

import (
	"bytes"
	"crypto/ecdsa"
	"crypto/ed25519"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"errors"
	"math/big"
	"strings"
)

const (
	AlgEdDSA = "EdDSA"
	AlgES256 = "ES256"

	// TypProof is the type of a proof of possession; TypDirectory, of an answer the directory seals.
	TypProof     = "aos-proof+jws"
	TypDirectory = "aos-directory+jws"
)

var b64 = base64.RawURLEncoding

// JWK is a public key: Ed25519 (kty OKP) or P-256 (kty EC). It never holds a
// private part.
type JWK struct {
	Kty string `json:"kty"`
	Crv string `json:"crv"`
	X   string `json:"x"`
	Y   string `json:"y,omitempty"`
}

// ErrPrivate is returned for a key that carries its private part.
var ErrPrivate = errors.New("the key carries a private part")

// ParsePublic reads a JWK as an organisation deposits it. It refuses a key
// that holds a private part ("d"), a key of another kind than the two allowed,
// and a key that is not a point of its curve. Members that only describe the
// use of a key are let through and dropped.
func ParsePublic(raw []byte) (JWK, error) {
	var members map[string]json.RawMessage
	if err := json.Unmarshal(raw, &members); err != nil || members == nil {
		return JWK{}, errors.New("not a JSON object")
	}
	for _, private := range []string{"d", "p", "q", "dp", "dq", "qi", "k"} {
		if _, ok := members[private]; ok {
			return JWK{}, ErrPrivate
		}
	}
	for name := range members {
		switch name {
		case "kty", "crv", "x", "y", "kid", "use", "alg", "key_ops":
		default:
			return JWK{}, errors.New("unexpected member " + name)
		}
	}
	text := func(name string) (string, error) {
		var s string
		if v, ok := members[name]; ok {
			if err := json.Unmarshal(v, &s); err != nil {
				return "", errors.New(name + " must be a string")
			}
		}
		return s, nil
	}
	var k JWK
	var err error
	if k.Kty, err = text("kty"); err != nil {
		return JWK{}, err
	}
	if k.Crv, err = text("crv"); err != nil {
		return JWK{}, err
	}
	if k.X, err = text("x"); err != nil {
		return JWK{}, err
	}
	if k.Y, err = text("y"); err != nil {
		return JWK{}, err
	}
	if _, err := k.public(); err != nil {
		return JWK{}, err
	}
	// re-encoded, so that one key has one spelling
	x, _ := b64.DecodeString(k.X)
	k.X = b64.EncodeToString(x)
	if k.Kty == "EC" {
		y, _ := b64.DecodeString(k.Y)
		k.Y = b64.EncodeToString(y)
	} else {
		k.Y = ""
	}
	return k, nil
}

// Algorithm is the one algorithm a key signs with.
func (k JWK) Algorithm() string {
	if k.Kty == "OKP" {
		return AlgEdDSA
	}
	return AlgES256
}

// Thumbprint is the identifier of a key: RFC 7638, SHA-256, base64url.
func (k JWK) Thumbprint() string {
	var canonical string
	if k.Kty == "OKP" {
		canonical = `{"crv":"` + k.Crv + `","kty":"OKP","x":"` + k.X + `"}`
	} else {
		canonical = `{"crv":"` + k.Crv + `","kty":"EC","x":"` + k.X + `","y":"` + k.Y + `"}`
	}
	sum := sha256.Sum256([]byte(canonical))
	return b64.EncodeToString(sum[:])
}

// public gives the key as the standard library verifies with.
func (k JWK) public() (any, error) {
	switch {
	case k.Kty == "OKP" && k.Crv == "Ed25519":
		x, err := b64.DecodeString(k.X)
		if err != nil || len(x) != ed25519.PublicKeySize {
			return nil, errors.New("x must be the 32 bytes of an Ed25519 key, in base64url")
		}
		return ed25519.PublicKey(x), nil
	case k.Kty == "EC" && k.Crv == "P-256":
		x, err1 := b64.DecodeString(k.X)
		y, err2 := b64.DecodeString(k.Y)
		if err1 != nil || err2 != nil || len(x) != 32 || len(y) != 32 {
			return nil, errors.New("x and y must be the 32-byte coordinates of a P-256 key, in base64url")
		}
		pub, err := ecdsa.ParseUncompressedPublicKey(elliptic.P256(), append(append([]byte{4}, x...), y...))
		if err != nil {
			return nil, errors.New("x and y are not a point of P-256")
		}
		return pub, nil
	}
	return nil, errors.New("only Ed25519 (kty OKP) and P-256 (kty EC) keys are accepted")
}

// verify checks a signature over the JWS signing input.
func (k JWK) verify(input, signature []byte) bool {
	pub, err := k.public()
	if err != nil {
		return false
	}
	switch key := pub.(type) {
	case ed25519.PublicKey:
		return len(signature) == ed25519.SignatureSize && ed25519.Verify(key, input, signature)
	case *ecdsa.PublicKey:
		if len(signature) != 64 {
			return false
		}
		digest := sha256.Sum256(input)
		r, s := new(big.Int).SetBytes(signature[:32]), new(big.Int).SetBytes(signature[32:])
		return ecdsa.Verify(key, digest[:], r, s)
	}
	return false
}

// A proof is refused for one of these reasons, told apart so that the answer
// can say which.
var (
	ErrProofShape     = errors.New("the proof is not a compact JWS")
	ErrProofHeader    = errors.New("the header of the proof is not the one expected")
	ErrProofPayload   = errors.New("the proof does not sign the challenge")
	ErrProofExpired   = errors.New("the challenge has expired")
	ErrProofSignature = errors.New("the signature of the proof does not verify with the deposited key")
)

// CheckProof checks a proof of possession: a compact JWS whose payload is
// exactly the challenge, signed with the private half of key. The order is
// the one of the contract: the header first (its type, an algorithm of the
// closed list that is the one of the key, the identifier of the key, and no
// parameter the directory would have to understand), then the payload, then
// whether the challenge has expired, and the signature last.
func CheckProof(proof string, key JWK, challenge string, expired bool) error {
	parts := strings.Split(strings.TrimSpace(proof), ".")
	if len(parts) != 3 || parts[0] == "" || parts[2] == "" {
		return ErrProofShape
	}
	rawHeader, err1 := b64.DecodeString(parts[0])
	payload, err2 := b64.DecodeString(parts[1])
	signature, err3 := b64.DecodeString(parts[2])
	if err1 != nil || err2 != nil || err3 != nil {
		return ErrProofShape
	}
	var header map[string]json.RawMessage
	if err := json.Unmarshal(rawHeader, &header); err != nil || header == nil {
		return ErrProofShape
	}
	str := func(name string) string {
		var s string
		_ = json.Unmarshal(header[name], &s)
		return s
	}
	alg := str("alg")
	switch {
	case str("typ") != TypProof:
		return ErrProofHeader
	case alg != AlgEdDSA && alg != AlgES256:
		return ErrProofHeader
	case alg != key.Algorithm():
		return ErrProofHeader
	case str("kid") != key.Thumbprint():
		return ErrProofHeader
	}
	if _, critical := header["crit"]; critical {
		return ErrProofHeader
	}
	if _, embedded := header["jwk"]; embedded {
		// the key that counts is the one deposited, never one the proof brings
		return ErrProofHeader
	}
	if subtle.ConstantTimeCompare(payload, []byte(challenge)) != 1 {
		return ErrProofPayload
	}
	if expired {
		return ErrProofExpired
	}
	if !key.verify([]byte(parts[0]+"."+parts[1]), signature) {
		return ErrProofSignature
	}
	return nil
}

// Sealed is an answer of the directory: a JWS in general JSON serialization
// with its payload attached (RFC 7515, 7.2.1).
type Sealed struct {
	Payload    string      `json:"payload"`
	Signatures []Signature `json:"signatures"`
}

type Signature struct {
	Protected string `json:"protected"`
	Signature string `json:"signature"`
}

// Signer seals the answers of the directory with its own Ed25519 key.
type Signer struct {
	private ed25519.PrivateKey
	Public  JWK
	Kid     string
	header  string
}

// NewSigner makes a signer from the 32-byte seed of an Ed25519 key.
func NewSigner(seed []byte) (*Signer, error) {
	if len(seed) != ed25519.SeedSize {
		return nil, errors.New("the seed of the directory key must be 32 bytes")
	}
	private := ed25519.NewKeyFromSeed(seed)
	public := JWK{Kty: "OKP", Crv: "Ed25519", X: b64.EncodeToString(private.Public().(ed25519.PublicKey))}
	kid := public.Thumbprint()
	header, _ := json.Marshal(map[string]string{"alg": AlgEdDSA, "typ": TypDirectory, "kid": kid})
	return &Signer{private: private, Public: public, Kid: kid, header: b64.EncodeToString(header)}, nil
}

// NewSeed draws the seed of a new directory key.
func NewSeed() ([]byte, error) {
	seed := make([]byte, ed25519.SeedSize)
	_, err := rand.Read(seed)
	return seed, err
}

// Seal seals a payload: the bytes given are the bytes signed.
func (s *Signer) Seal(payload []byte) Sealed {
	body := b64.EncodeToString(payload)
	signature := ed25519.Sign(s.private, []byte(s.header+"."+body))
	return Sealed{Payload: body, Signatures: []Signature{{Protected: s.header, Signature: b64.EncodeToString(signature)}}}
}

// Open checks a sealed answer against the key of a directory and gives its
// payload. It is what a verifier does; the server uses it in its tests.
func Open(sealed Sealed, key JWK) ([]byte, error) {
	if len(sealed.Signatures) != 1 {
		return nil, errors.New("one signature is expected")
	}
	sig := sealed.Signatures[0]
	rawHeader, err := b64.DecodeString(sig.Protected)
	if err != nil {
		return nil, errors.New("the protected header is not base64url")
	}
	var header struct {
		Alg, Typ, Kid string
	}
	if err := json.Unmarshal(rawHeader, &header); err != nil {
		return nil, errors.New("the protected header is not JSON")
	}
	if header.Typ != TypDirectory || header.Alg != key.Algorithm() || header.Kid != key.Thumbprint() {
		return nil, errors.New("the answer was not sealed by this directory key")
	}
	signature, err := b64.DecodeString(sig.Signature)
	if err != nil || !key.verify([]byte(sig.Protected+"."+sealed.Payload), signature) {
		return nil, errors.New("the seal does not verify")
	}
	payload, err := b64.DecodeString(sealed.Payload)
	if err != nil {
		return nil, errors.New("the payload is not base64url")
	}
	return payload, nil
}

// Marshal writes JSON as the directory publishes it: compact, and without the
// escaping of <, > and & that Go adds for HTML.
func Marshal(v any) ([]byte, error) {
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	if err := enc.Encode(v); err != nil {
		return nil, err
	}
	return bytes.TrimRight(buf.Bytes(), "\n"), nil
}
