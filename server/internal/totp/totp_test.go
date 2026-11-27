package totp

import (
	"strings"
	"testing"
	"time"
)

// The codes of RFC 6238, appendix B (SHA-1), cut to six digits.
func TestCodesOfTheRFC(t *testing.T) {
	secret := []byte("12345678901234567890")
	for at, want := range map[int64]string{59: "287082", 1111111109: "081804", 1111111111: "050471", 1234567890: "005924", 2000000000: "279037"} {
		if got := Code(secret, Step(time.Unix(at, 0))); got != want {
			t.Errorf("code at %d = %s, want %s", at, got, want)
		}
	}
}

func TestCheck(t *testing.T) {
	secret := []byte("12345678901234567890")
	at := time.Unix(1111111111, 0)
	step, ok := Check(secret, "050 471", at, 0)
	if !ok || step != Step(at) {
		t.Fatalf("the code of the moment: %v %d", ok, step)
	}
	// good once: the same code, or an older one, is refused after it
	if _, ok := Check(secret, "050471", at, step); ok {
		t.Error("a code served twice")
	}
	// the step before and the step after are accepted; two steps away is not
	if _, ok := Check(secret, Code(secret, Step(at)-1), at, 0); !ok {
		t.Error("the code of the step before is refused")
	}
	if _, ok := Check(secret, Code(secret, Step(at)+1), at, 0); !ok {
		t.Error("the code of the step after is refused")
	}
	if _, ok := Check(secret, Code(secret, Step(at)+2), at, 0); ok {
		t.Error("a code two steps away is accepted")
	}
	for _, bad := range []string{"", "12345", "1234567", "abcdef"} {
		if _, ok := Check(secret, bad, at, 0); ok {
			t.Errorf("%q is accepted", bad)
		}
	}
}

func TestURL(t *testing.T) {
	secret, err := NewSecret()
	if err != nil || len(secret) != 20 {
		t.Fatal(err)
	}
	link := URL(secret, "Algeria Open Standard", "karim@atlas-conseil.dz")
	for _, want := range []string{"otpauth://totp/Algeria%20Open%20Standard:karim@atlas-conseil.dz?", "secret=" + Text(secret), "issuer=Algeria+Open+Standard", "digits=6", "period=30", "algorithm=SHA1"} {
		if !strings.Contains(link, want) {
			t.Errorf("%s does not hold %s", link, want)
		}
	}
}
