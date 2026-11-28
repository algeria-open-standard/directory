package jose

import (
	"bytes"
	"crypto/ed25519"
	"encoding/json"
	"errors"
	"io"
	"regexp"
	"strings"
)

// Witnessing a seal (spec/trust.md, 5.8; spec/seal.md, 6): the holder of a key
// sends the fingerprint of a seal it made, in a request signed with that key;
// the directory answers a receipt sealed with its own.

const (
	// TypWitnessRequest is the type of what a holder sends; TypWitness, of the receipt.
	TypWitnessRequest = "aos-witness-request+jws"
	TypWitness        = "aos-witness+jws"
)

var fingerprintForm = regexp.MustCompile(`^sha-256:[0-9a-f]{64}$`)

// ErrNotARequest is returned for a body that is not a request to witness a
// seal: the directory answers "invalid" whatever the reason.
var ErrNotARequest = errors.New("not a request to witness a seal")

// WitnessRequest is a request read, before its signature is judged: the
// directory must first find the key it names.
type WitnessRequest struct {
	Fingerprint string
	Directory   string
	Kid         string
	Alg         string

	input     []byte
	signature []byte
}

// object reads the bytes of a JSON object and refuses a member written twice.
// Members come back as they were written.
func object(raw []byte) (map[string]json.RawMessage, error) {
	dec := json.NewDecoder(bytes.NewReader(raw))
	open, err := dec.Token()
	if err != nil || open != json.Delim('{') {
		return nil, errors.New("not a JSON object")
	}
	out := map[string]json.RawMessage{}
	for dec.More() {
		name, err := dec.Token()
		if err != nil {
			return nil, err
		}
		key, ok := name.(string)
		if !ok {
			return nil, errors.New("not a JSON object")
		}
		if _, twice := out[key]; twice {
			return nil, errors.New("a member is written twice: " + key)
		}
		var value json.RawMessage
		if err := dec.Decode(&value); err != nil {
			return nil, err
		}
		out[key] = value
	}
	if _, err := dec.Token(); err != nil {
		return nil, err
	}
	if _, err := dec.Token(); err != io.EOF {
		return nil, errors.New("something follows the object")
	}
	return out, nil
}

// text reads a member that must be a JSON string.
func text(members map[string]json.RawMessage, name string) (string, bool) {
	raw, ok := members[name]
	if !ok || len(raw) == 0 || raw[0] != '"' {
		return "", false
	}
	var s string
	if err := json.Unmarshal(raw, &s); err != nil {
		return "", false
	}
	return s, true
}

// compact splits a JWS in compact serialization into its three parts, decoded.
func compact(jws string) (header, payload, signature, input []byte, err error) {
	parts := strings.Split(jws, ".")
	if len(parts) != 3 || parts[0] == "" || parts[1] == "" || parts[2] == "" {
		return nil, nil, nil, nil, errors.New("not a JWS in compact serialization")
	}
	header, err1 := b64.DecodeString(parts[0])
	payload, err2 := b64.DecodeString(parts[1])
	signature, err3 := b64.DecodeString(parts[2])
	if err1 != nil || err2 != nil || err3 != nil {
		return nil, nil, nil, nil, errors.New("not a JWS in compact serialization")
	}
	return header, payload, signature, []byte(parts[0] + "." + parts[1]), nil
}

// ReadWitnessRequest reads a request as the first step of trust.md 5.8.1
// says: a compact JWS, a header with its three members and no other, a
// payload with its two and no other, each in its form. It judges nothing else.
func ReadWitnessRequest(body string) (WitnessRequest, error) {
	rawHeader, rawPayload, signature, input, err := compact(strings.TrimSpace(body))
	if err != nil {
		return WitnessRequest{}, ErrNotARequest
	}
	header, err := object(rawHeader)
	if err != nil || len(header) != 3 {
		return WitnessRequest{}, ErrNotARequest
	}
	alg, ok1 := text(header, "alg")
	typ, ok2 := text(header, "typ")
	kid, ok3 := text(header, "kid")
	if !ok1 || !ok2 || !ok3 || typ != TypWitnessRequest || (alg != AlgEdDSA && alg != AlgES256) || kid == "" {
		return WitnessRequest{}, ErrNotARequest
	}
	payload, err := object(rawPayload)
	if err != nil || len(payload) != 2 {
		return WitnessRequest{}, ErrNotARequest
	}
	fingerprint, ok1 := text(payload, "fingerprint")
	directory, ok2 := text(payload, "directory")
	if !ok1 || !ok2 || !fingerprintForm.MatchString(fingerprint) || directory == "" {
		return WitnessRequest{}, ErrNotARequest
	}
	return WitnessRequest{Fingerprint: fingerprint, Directory: directory, Kid: kid, Alg: alg, input: input, signature: signature}, nil
}

// SignedBy says whether the request bears the signature of this key: the key
// it names, of the type its algorithm says.
func (r WitnessRequest) SignedBy(key JWK) bool {
	return key.Algorithm() == r.Alg && key.Thumbprint() == r.Kid && key.verify(r.input, r.signature)
}

// Receipt is what a receipt says, its members in the order the standard
// writes them (trust.md, 5.8.2).
type Receipt struct {
	Fingerprint string     `json:"fingerprint"`
	Kid         string     `json:"kid"`
	WitnessedAt string     `json:"witnessedAt"`
	Directory   string     `json:"directory"`
	Log         ReceiptLog `json:"log"`
}

// ReceiptLog is the place of the entry in the public log.
type ReceiptLog struct {
	Seq  int64  `json:"seq"`
	Hash string `json:"hash"`
}

// Receipt seals a receipt with the key of the directory: a JWS in compact
// serialization, of a type no other signature of the standard has.
func (s *Signer) Receipt(r Receipt) (string, error) {
	payload, err := Marshal(r)
	if err != nil {
		return "", err
	}
	// alg, typ, kid, written in this order
	header := `{"alg":"` + AlgEdDSA + `","typ":"` + TypWitness + `","kid":"` + s.Kid + `"}`
	input := b64.EncodeToString([]byte(header)) + "." + b64.EncodeToString(payload)
	return input + "." + b64.EncodeToString(ed25519.Sign(s.private, []byte(input))), nil
}

// OpenReceipt checks a receipt against the key of a directory and gives what
// it says. It is what a verifier does once it knows the receipt is of the
// seal it lies beside; the server uses it in its tests.
func OpenReceipt(receipt string, key JWK) (Receipt, error) {
	var out Receipt
	rawHeader, rawPayload, signature, input, err := compact(receipt)
	if err != nil {
		return out, err
	}
	header, err := object(rawHeader)
	if err != nil || len(header) != 3 {
		return out, errors.New("the header of the receipt is not the one expected")
	}
	alg, _ := text(header, "alg")
	typ, _ := text(header, "typ")
	kid, _ := text(header, "kid")
	if typ != TypWitness || alg != key.Algorithm() || kid != key.Thumbprint() {
		return out, errors.New("the receipt was not sealed by this directory key")
	}
	if !key.verify(input, signature) {
		return out, errors.New("the seal of the receipt does not verify")
	}
	members, err := object(rawPayload)
	if err != nil || len(members) != 5 {
		return out, errors.New("the receipt does not have its five members")
	}
	if err := json.Unmarshal(rawPayload, &out); err != nil {
		return out, err
	}
	return out, nil
}
