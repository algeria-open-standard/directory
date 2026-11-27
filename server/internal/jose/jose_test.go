package jose

import (
	"errors"
	"testing"
)

// The thumbprint of an Ed25519 key, on the example of RFC 8037, appendix A.3.
func TestThumbprint(t *testing.T) {
	k, err := ParsePublic([]byte(`{"kty":"OKP","crv":"Ed25519","x":"11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo"}`))
	if err != nil {
		t.Fatal(err)
	}
	if got := k.Thumbprint(); got != "kPrK_qmxVWaYVA9wwBF6Iuo3vVzz7TxHCTwXBygrS4k" {
		t.Errorf("thumbprint = %s", got)
	}
	if k.Algorithm() != AlgEdDSA {
		t.Errorf("algorithm = %s", k.Algorithm())
	}
}

func TestParsePublic(t *testing.T) {
	// the private key of the same example: refused, whatever else it holds
	_, err := ParsePublic([]byte(`{"kty":"OKP","crv":"Ed25519","d":"nWGxne_9WmC6hEr0kuwsxERJxWl7MmkZcDusAxyuf2A","x":"11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo"}`))
	if !errors.Is(err, ErrPrivate) {
		t.Errorf("a private key: %v", err)
	}
	for _, bad := range []string{
		`[]`, `"key"`, `{}`,
		`{"kty":"oct","k":"c2VjcmV0"}`,
		`{"kty":"OKP","crv":"Ed25519","x":"AAAA"}`,
		`{"kty":"OKP","crv":"Ed25519","x":"11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo","extra":1}`,
		`{"kty":"EC","crv":"P-384","x":"11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo","y":"11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo"}`,
	} {
		if _, err := ParsePublic([]byte(bad)); err == nil {
			t.Errorf("%s was taken as a key", bad)
		}
	}
	// what only describes the use of a key is let through, and dropped
	k, err := ParsePublic([]byte(`{"kty":"OKP","crv":"Ed25519","x":"11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo","kid":"mine","use":"sig","alg":"EdDSA"}`))
	if err != nil || k != (JWK{Kty: "OKP", Crv: "Ed25519", X: "11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo"}) {
		t.Errorf("key with a use: %+v %v", k, err)
	}
}

func TestSealAndOpen(t *testing.T) {
	seed, _ := NewSeed()
	signer, err := NewSigner(seed)
	if err != nil {
		t.Fatal(err)
	}
	sealed := signer.Seal([]byte(`{"a":1}`))
	payload, err := Open(sealed, signer.Public)
	if err != nil || string(payload) != `{"a":1}` {
		t.Fatalf("open: %s %v", payload, err)
	}
	sealed.Payload = b64.EncodeToString([]byte(`{"a":2}`))
	if _, err := Open(sealed, signer.Public); err == nil {
		t.Error("a changed payload opens")
	}
	// the same seed gives the same key: the directory keeps its identity across restarts
	again, _ := NewSigner(seed)
	if again.Kid != signer.Kid {
		t.Error("the key of the directory changed")
	}
}

func TestMarshalWritesNamesAsTheyAre(t *testing.T) {
	raw, _ := Marshal(map[string]string{"name": "A <B> & C"})
	if string(raw) != `{"name":"A <B> & C"}` {
		t.Errorf("marshal = %s", raw)
	}
}
