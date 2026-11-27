# AOS directory: the server

The server of the Algeria Open Standard key directory: organisations open an
account, an administrator validates it, they deposit public keys they created
themselves and prove they hold the private half; anyone reads the keys.

The contract with the web application is [../API.md](../API.md). Read it first.

## Running

Go 1.26, a PostgreSQL database. Nothing else.

```sh
cd server
go build -o bin/server.exe ./cmd/server
./bin/server.exe                       # runs the directory
./bin/server.exe -admin you@example.dz # creates an administrator, or resets a password; printed once
./bin/server.exe -admin-totp you@example.dz   # gives that administrator a second factor; printed once
```

Migrations are embedded and applied at start.

| Variable | Default | |
| --- | --- | --- |
| `DATABASE_URL` | `postgres://payroll:payroll@127.0.0.1:5440/aos_directory?sslmode=disable` | |
| `ADDR` | `127.0.0.1:8190` | |
| `PUBLIC_URL` | `http://127.0.0.1:5183` | The address people see. It goes into e-mails and into the challenges an organisation signs, and decides whether cookies are `Secure`. **Changing it invalidates the challenges in progress.** |
| `DATA_DIR` | `data` | Supporting documents and the key of the directory, encrypted |
| `DATA_KEY` | | 32 bytes in base64. Without it a key is created beside the data, with a warning: development only |
| `WEB_DIR` | `../web/dist` | The built web application, served when the folder exists |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM` | | Without `SMTP_HOST`, e-mails are written to the log (the confirmation links are read there) |
| `TRUST_PROXY` | | Set it when the server is behind a proxy that sets `X-Forwarded-For` |

## Backing up

Three things, together: the database, `DATA_DIR`, and `DATA_KEY`. Without
`DATA_KEY` the documents and the second factors do not open, and **the key of
the directory is lost**: every verifier would have to learn a new one.

## Tests

```sh
go test ./...
```

They need a scratch database, which they empty: `TEST_DATABASE_URL`, or
`aos_directory_test` on the Postgres of the machine. Without one they are skipped.

## What is never stored, and what is

- **A private key of an organisation**: never received. A JWK that carries a
  private part is refused before anything is done with it.
- **Passwords**: Argon2id (19 MiB, 2 passes), never in the clear.
- **Session tokens and the links sent by e-mail**: only their SHA-256.
- **The secret of a second factor**: encrypted with `DATA_KEY`, bound to its account.
- **Recovery codes**: only their SHA-256; each is good once.
- **Supporting documents**: encrypted on disk, each bound to its record.
- **The key of the directory**: its seed, encrypted in `DATA_DIR`. It is created at
  the first start and never written to a log.

## Layout

```
cmd/server/            the program and its flags
internal/api/          the routes: public.go, auth.go, organisation.go, keys.go, admin.go, emails.go
internal/jose/         public JWK, thumbprint, proof of possession, sealing of the answers
internal/totp/         the second factor (RFC 6238)
internal/vault/        AES-256-GCM for what must not be in the clear
internal/db/           the pool and the embedded migrations
internal/mail/         SMTP, or the log
```

## What to know before changing it

- Every request that changes something must carry `X-AOS: 1`; an administrator's
  session and a user's session never open each other's routes.
- An act that changes what the directory publishes (a key registered, closed or
  revoked, a holder validated or closed) appends an entry to the public log
  **in the same transaction**. The log is a hash chain: never edit it by hand.
- A key is never deleted once its possession was proved.
- Rate limits are kept in memory: enough for one server, not for several.
