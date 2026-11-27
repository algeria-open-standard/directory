// The server of the Algeria Open Standard key directory.
//
//	server                         runs the directory
//	server -admin <e-mail>         creates an administrator, or resets a password, and prints it once
//	server -admin-totp <e-mail>    gives an administrator a second factor, and prints its secret once
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"aosdirectory/internal/api"
	"aosdirectory/internal/db"
	"aosdirectory/internal/jose"
	"aosdirectory/internal/mail"
	"aosdirectory/internal/vault"
)

func env(name, fallback string) string {
	if v := os.Getenv(name); v != "" {
		return v
	}
	return fallback
}

// directorySigner opens the key the directory seals its answers with, creating
// it on the first start. Only its seed is kept, encrypted in the vault; the
// key is never written to a log.
func directorySigner(v *vault.Vault) (*jose.Signer, error) {
	const name = "directory-key"
	seed, err := v.Get(name)
	if errors.Is(err, vault.ErrNotFound) {
		if seed, err = jose.NewSeed(); err != nil {
			return nil, err
		}
		if err = v.Put(name, seed); err != nil {
			return nil, err
		}
		log.Printf("a key of the directory was created: back up the data directory and DATA_KEY together, or every verifier will have to learn a new key")
	} else if err != nil {
		return nil, fmt.Errorf("the key of the directory does not open (was DATA_KEY changed?): %w", err)
	}
	return jose.NewSigner(seed)
}

func main() {
	admin := flag.String("admin", "", "create an administrator of this e-mail, or reset its password")
	adminTotp := flag.String("admin-totp", "", "give the administrator of this e-mail a second factor")
	flag.Parse()

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	pool, err := db.Connect(ctx, env("DATABASE_URL", "postgres://payroll:payroll@127.0.0.1:5440/aos_directory?sslmode=disable"))
	if err != nil {
		log.Fatal(err)
	}
	defer pool.Close()
	if err := db.Migrate(ctx, pool); err != nil {
		log.Fatal(err)
	}

	dataDir := env("DATA_DIR", "data")
	v, generated, err := vault.Open(dataDir, os.Getenv("DATA_KEY"))
	if err != nil {
		log.Fatal(err)
	}

	if *admin != "" {
		password, err := api.CreateAdmin(ctx, pool, *admin)
		if err != nil {
			log.Fatal(err)
		}
		fmt.Printf("administrator: %s\n  password: %s\nIt is shown once. Sign in at /admin.\n", *admin, password)
		return
	}
	if *adminTotp != "" {
		secret, link, err := api.EnableAdminTotp(ctx, pool, v, *adminTotp)
		if err != nil {
			log.Fatal(err)
		}
		fmt.Printf("second factor of %s\n  secret: %s\n  %s\nIt is shown once.\n", *adminTotp, secret, link)
		return
	}

	if generated {
		log.Printf("DATA_KEY is not set: what is in %s is encrypted with a key kept beside it (development only)", dataDir)
	}
	signer, err := directorySigner(v)
	if err != nil {
		log.Fatal(err)
	}

	var sender mail.Sender = mail.Log{}
	if host := os.Getenv("SMTP_HOST"); host != "" {
		smtp, err := mail.NewSMTP(host, os.Getenv("SMTP_PORT"), os.Getenv("SMTP_USER"), os.Getenv("SMTP_PASSWORD"), env("MAIL_FROM", "Algeria Open Standard <no-reply@localhost>"))
		if err != nil {
			log.Fatal(err)
		}
		sender = smtp
	} else {
		log.Printf("SMTP_HOST is not set: e-mails are written to this log instead of being sent")
	}

	addr := env("ADDR", "127.0.0.1:8190")
	srv, err := api.New(api.Config{
		Pool:       pool,
		Vault:      v,
		Mail:       sender,
		Signer:     signer,
		PublicURL:  env("PUBLIC_URL", "http://127.0.0.1:5183"),
		WebDir:     env("WEB_DIR", "../web/dist"),
		TrustProxy: os.Getenv("TRUST_PROXY") != "",
	})
	if err != nil {
		log.Fatal(err)
	}
	server := &http.Server{
		Addr:              addr,
		Handler:           srv,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       60 * time.Second,
		WriteTimeout:      60 * time.Second,
		IdleTimeout:       120 * time.Second,
		MaxHeaderBytes:    32 << 10,
	}
	go func() {
		<-ctx.Done()
		shutdown, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		_ = server.Shutdown(shutdown)
	}()
	log.Printf("directory listening on http://%s (key of the directory: %s)", addr, signer.Kid)
	if err := server.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Fatal(err)
	}
}
