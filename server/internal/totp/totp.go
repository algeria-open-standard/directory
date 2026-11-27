// Package totp is the second factor of an account: time-based one-time
// passwords (RFC 6238) with HMAC-SHA-1, six digits and steps of thirty
// seconds, which is what every authenticator application reads.
package totp

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha1"
	"crypto/subtle"
	"encoding/base32"
	"encoding/binary"
	"fmt"
	"net/url"
	"strings"
	"time"
)

const (
	period = 30
	digits = 6
	// a code of the step before or after is accepted: clocks differ
	window = 1
)

var encoding = base32.StdEncoding.WithPadding(base32.NoPadding)

// NewSecret draws a secret: 20 random bytes, as RFC 4226 recommends.
func NewSecret() ([]byte, error) {
	secret := make([]byte, 20)
	_, err := rand.Read(secret)
	return secret, err
}

// Text is a secret as a person types it into an application.
func Text(secret []byte) string { return encoding.EncodeToString(secret) }

// URL is what an authenticator application reads from a QR code.
func URL(secret []byte, issuer, account string) string {
	q := url.Values{}
	q.Set("secret", Text(secret))
	q.Set("issuer", issuer)
	q.Set("algorithm", "SHA1")
	q.Set("digits", fmt.Sprint(digits))
	q.Set("period", fmt.Sprint(period))
	return "otpauth://totp/" + url.PathEscape(issuer+":"+account) + "?" + q.Encode()
}

// Step is the time step a moment falls in.
func Step(at time.Time) int64 { return at.Unix() / period }

// Code is the code of a step.
func Code(secret []byte, step int64) string {
	var counter [8]byte
	binary.BigEndian.PutUint64(counter[:], uint64(step))
	mac := hmac.New(sha1.New, secret)
	mac.Write(counter[:])
	sum := mac.Sum(nil)
	offset := sum[len(sum)-1] & 0x0f
	value := binary.BigEndian.Uint32(sum[offset:offset+4]) & 0x7fffffff
	return fmt.Sprintf("%06d", value%1_000_000)
}

// Check says whether a code is good at a moment, and for which step. A code
// is accepted for the current step and the one on each side, and only for a
// step later than lastStep: a code that was used, or an older one, is refused,
// so that a code read over a shoulder serves nobody.
func Check(secret []byte, code string, at time.Time, lastStep int64) (step int64, ok bool) {
	code = strings.ReplaceAll(strings.TrimSpace(code), " ", "")
	if len(code) != digits {
		return 0, false
	}
	now := Step(at)
	for s := now - window; s <= now+window; s++ {
		// every candidate is compared, in constant time, whether or not one matched
		if subtle.ConstantTimeCompare([]byte(Code(secret, s)), []byte(code)) == 1 && s > lastStep {
			step, ok = s, true
		}
	}
	return step, ok
}
