# Algeria Open Standard: the site and the key directory

The public site of [Algeria Open Standard](https://github.com/algeria-open-standard/standard)
and the directory of public keys that section 5 of its `spec/trust.md` describes.

| | |
| --- | --- |
| `web/` | The site (React, Vite, Tailwind): the first page, the verification of a file in the browser, the public directory, the accounts of organisations, the administration |
| `server/` | The server (Go, PostgreSQL): accounts, validation, keys with proof of possession, the sealed answers of the directory protocol, the public log |
| `API.md` | The contract between the two |

| | |
| --- | --- |
| This repository | https://github.com/algeria-open-standard/directory |
| The standard: specification, formats, reference tool | https://github.com/algeria-open-standard/standard |
| AOS Signer, the desktop application the site offers | https://github.com/algeria-open-standard/signer |

## What the directory does, and never does

An organisation opens an account, an administrator of the directory validates
it on supporting documents, and the organisation deposits public keys that it
created itself, proving for each that it holds the private key
(`aos prove`, from the reference tool of the standard).

The directory never creates, receives or keeps a private key. Every key stays
published with its whole history, also after its holder has ceased to exist.
Every answer a verifier reads is sealed by the directory's own key.

## Running it

```sh
# the server, on 127.0.0.1:8190 (see server/README.md for the environment)
cd server && go run ./cmd/server

# the site, on 127.0.0.1:5183, proxying the server
cd web && pnpm install && pnpm dev
```

`pnpm build` in `web/` writes `web/dist`, which the server serves when it is
there: one binary then runs the whole site.

## Checking it

```sh
cd server && go test ./...          # needs the scratch database aos_directory_test
cd web && pnpm exec tsc -b && pnpm exec oxlint src && pnpm build
cd web && pnpm check:examples   # the browser reader against the vectors of the standard (formats/*/examples/vectors.json)
cd web && pnpm sync:standard    # refreshes what the site takes from the standard: vocabularies, formats, versions, the reference tool's output
cd web && pnpm check:wording    # the texts of the site against its wording rules (see "The site")
PW=<path of playwright-core> node e2e/journey.cjs shots
```

`e2e/journey.cjs` drives a real browser through the whole life of an organisation:
sign-up, confirmation, supporting document, validation by an administrator,
second factor, a key made by `aos keygen`, its proof by `aos prove`, publication,
then a file sealed with that key is verified on the page and its origin is known
through the directory.

## The site

- **Sharing a copy** (`/share`) happens in the browser too: the holder of an
  employee file ticks what a copy keeps, the rest is withheld as the core
  defines (`web/src/lib/aos/hr.ts`, and a ZIP writer in `zip.ts` that writes
  what the strict reader reads), and the copy is read again before it is
  saved. `pnpm check:examples` holds it to the example of the standard, entry
  for entry. Under the verdict of an employee file, `/verify` lays out its
  payslips, and prints the verified result on one or two pages.
- **Verifying a file** happens in the browser: the file is read there and is
  sent nowhere. Only the identifiers of the sealing keys are asked of the
  directory. The reader is the reference implementation of the standard,
  rewritten for a page (`web/src/lib/aos`), and must reach the verdicts the
  standard publishes for its examples (`vectors.json` of each format). It
  takes any file of the standard by its media type: the container, the chain,
  the seals and their dates are verified whatever the format; the content is
  checked for `.hr`, and of a `.firm`, a `.books` or an `.invoice` the page
  says that the content was not checked.
- **AOS Signer**, the desktop application that keeps a company's key, has its
  page at `/signer`, with the download. `pnpm build` first runs
  `web/scripts/signer-release.mjs`: it copies the build found beside this
  repository (`../aos-signer/bin`, or `AOS_SIGNER_EXE`) into
  `web/public/downloads`, and writes the version, the size and the SHA-256 the
  page shows into `web/src/generated/signer.ts`, measured on that file. The
  SHA-256 is shown beside the download; it must be the one the repository of
  AOS Signer lists in its `CHECKSUMS` file, or the build stops. The
  executable is kept out of git. The pictures in `web/public/signer` are the
  application itself.
- **What the pages state of the standard is generated**, not typed: the
  formats and their versions, the versions of the core and of the seals, and
  what the reference tool prints for one example come from the registries and
  the tool of the standard (`pnpm sync:standard` writes
  `web/src/generated/standard.ts`; `pnpm check:examples` fails while it is
  stale).
- **The wording has two rules**, held by `pnpm check:wording`. The site says
  what the project is, an independent open-source project, and what its tools
  do: its texts do not speak of public bodies or of the law, and claim no
  standing of that kind. And a text has 25 words at most, on a public page and in an account alike.
- **Two languages**, English and Arabic, with the page direction that goes with
  each. Every text is in `web/src/i18n`; the e-mails of the server are in the
  same two languages.
- **The identity** is drawn, not pictured, and comes from one figure: the
  khatam (the eight-pointed star of zellige) is the seal of the standard and
  the weave behind the opening of the first page. The colours are the lime white of Algiers, the green and the red of
  the flag (the red kept for the seal, as wax is) and the brass of a door.
  See `web/src/design`. Type is set in six sizes and no other, and corners in
  two radii, one for what is pressed or typed in and one for what holds
  content (both in `web/src/styles.css`).
- **The pages of an account and of the administration** are tools, built from
  the same few pieces (`web/src/design/work.tsx`): a title, the state, one
  action; parts set off by a rule; lists as ruled tables; one window for every
  decision (`Dialog` in `web/src/design/ui.tsx`), which takes the whole screen
  on a phone. They carry no motif.
- **Motion** is kept to the opening of the first page, where a file is sealed
  segment after segment, and to what answers an action. Whoever asks the
  system for less motion gets the finished page at once.

## Licence

Apache-2.0, see [LICENSE](LICENSE).

## Legal context

The texts that bear on a key directory and on witnessing seals, and the
questions they leave open, are in section 1 of `spec/trust.md` of the
standard. Whoever operates a directory is responsible for the legal assessment
in their own situation.
