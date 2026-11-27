// Package mail sends the e-mails of the directory.
package mail

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/tls"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"log"
	"mime"
	"mime/multipart"
	"net"
	netmail "net/mail"
	"net/smtp"
	"net/textproto"
	"strconv"
	"strings"
	"time"
)

// Message is an e-mail in two forms of the same text: plain, and HTML.
type Message struct {
	To      string
	Subject string
	Text    string
	HTML    string
}

// Sender delivers a message, or says why it could not.
type Sender interface {
	Send(ctx context.Context, m Message) error
}

// ---- no server: the development machine ---------------------------------------

// Log writes messages to the server log instead of sending them: the link of
// a confirmation can be read there while no SMTP server is configured.
type Log struct{}

func (Log) Send(_ context.Context, m Message) error {
	log.Printf("e-mail not sent (no SMTP_HOST) — to %s — %s\n%s", m.To, m.Subject, m.Text)
	return nil
}

// ---- SMTP ----------------------------------------------------------------------

// SMTP sends through a mail server: implicit TLS on port 465, STARTTLS
// otherwise. A password is never sent over a connection that is not encrypted.
type SMTP struct {
	Host     string
	Port     int
	User     string
	Password string
	// From is the sender as recipients see it: "Algeria Open Standard <no-reply@example.dz>".
	From string
}

// NewSMTP checks a configuration: the sender must be an address.
func NewSMTP(host, port, user, password, from string) (*SMTP, error) {
	p := 587
	if port != "" {
		n, err := strconv.Atoi(port)
		if err != nil || n < 1 || n > 65535 {
			return nil, fmt.Errorf("SMTP_PORT %q is not a port", port)
		}
		p = n
	}
	if _, err := netmail.ParseAddress(from); err != nil {
		return nil, fmt.Errorf("MAIL_FROM %q is not an e-mail address: %w", from, err)
	}
	return &SMTP{Host: host, Port: p, User: user, Password: password, From: from}, nil
}

func (s *SMTP) Send(ctx context.Context, m Message) error {
	from, err := netmail.ParseAddress(s.From)
	if err != nil {
		return err
	}
	raw, err := build(s.From, from.Address, m)
	if err != nil {
		return err
	}

	dialer := net.Dialer{Timeout: 10 * time.Second}
	conn, err := dialer.DialContext(ctx, "tcp", net.JoinHostPort(s.Host, strconv.Itoa(s.Port)))
	if err != nil {
		return err
	}
	defer conn.Close()
	_ = conn.SetDeadline(time.Now().Add(30 * time.Second))
	secure := &tls.Config{ServerName: s.Host, MinVersion: tls.VersionTLS12}
	encrypted := false
	if s.Port == 465 {
		conn = tls.Client(conn, secure)
		encrypted = true
	}
	c, err := smtp.NewClient(conn, s.Host)
	if err != nil {
		return err
	}
	defer c.Close()
	if !encrypted {
		if ok, _ := c.Extension("STARTTLS"); ok {
			if err := c.StartTLS(secure); err != nil {
				return err
			}
			encrypted = true
		}
	}
	if s.User != "" {
		if !encrypted {
			return errors.New("the mail server offers no encryption: the password was not sent")
		}
		if err := c.Auth(smtp.PlainAuth("", s.User, s.Password, s.Host)); err != nil {
			return err
		}
	}
	if err := c.Mail(from.Address); err != nil {
		return err
	}
	if err := c.Rcpt(m.To); err != nil {
		return err
	}
	w, err := c.Data()
	if err != nil {
		return err
	}
	if _, err := w.Write(raw); err != nil {
		return err
	}
	if err := w.Close(); err != nil {
		return err
	}
	return c.Quit()
}

// build writes the message as it travels: headers, then the plain text and the
// HTML as alternatives of one another, both in UTF-8.
func build(from, fromAddress string, m Message) ([]byte, error) {
	if strings.ContainsAny(m.To, "\r\n") || strings.ContainsAny(m.Subject, "\r\n") {
		return nil, errors.New("a header of the message holds a line break")
	}
	id := make([]byte, 16)
	if _, err := rand.Read(id); err != nil {
		return nil, err
	}
	domain := fromAddress[strings.LastIndex(fromAddress, "@")+1:]

	var body bytes.Buffer
	parts := multipart.NewWriter(&body)
	for _, part := range []struct{ kind, text string }{{"text/plain", m.Text}, {"text/html", m.HTML}} {
		if part.text == "" {
			continue
		}
		w, err := parts.CreatePart(textproto.MIMEHeader{
			"Content-Type":              {part.kind + "; charset=UTF-8"},
			"Content-Transfer-Encoding": {"base64"},
		})
		if err != nil {
			return nil, err
		}
		encoded := base64.StdEncoding.EncodeToString([]byte(part.text))
		for len(encoded) > 76 {
			_, _ = w.Write([]byte(encoded[:76] + "\r\n"))
			encoded = encoded[76:]
		}
		_, _ = w.Write([]byte(encoded + "\r\n"))
	}
	if err := parts.Close(); err != nil {
		return nil, err
	}

	var out bytes.Buffer
	header := func(name, value string) { fmt.Fprintf(&out, "%s: %s\r\n", name, value) }
	if parsed, err := netmail.ParseAddress(from); err == nil {
		header("From", parsed.String()) // encodes a display name that is not ASCII
	} else {
		header("From", fromAddress)
	}
	header("To", m.To)
	header("Subject", mime.QEncoding.Encode("utf-8", m.Subject))
	header("Date", time.Now().Format(time.RFC1123Z))
	header("Message-ID", "<"+hex.EncodeToString(id)+"@"+domain+">")
	header("MIME-Version", "1.0")
	header("Content-Type", `multipart/alternative; boundary="`+parts.Boundary()+`"`)
	out.WriteString("\r\n")
	out.Write(body.Bytes())
	return out.Bytes(), nil
}
