// Puts the build of AOS Signer that the site offers into public/downloads, and
// writes what the page says about it (version, size, SHA-256) from the file
// itself, so that nothing of it is ever typed by hand.
//
//   node scripts/signer-release.mjs
//
// The executable is looked for beside this repository, in ../aos-signer/bin, or
// where AOS_SIGNER_EXE says. Its version is read from the source of the
// application, or from AOS_SIGNER_VERSION. Without a build to offer, the file
// already in public/downloads is kept and measured again; without that either,
// the page says there is no download.
//
// The repository of AOS Signer lists the SHA-256 of each published build in its
// CHECKSUMS file (written there by scripts/checksums.mjs from the same
// executable). When that repository is beside this one, the value measured here
// must be the one listed there, or the build stops.
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const web = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const signer = path.resolve(web, '..', '..', 'aos-signer')
const source = process.env.AOS_SIGNER_EXE ?? path.join(signer, 'bin', 'aos-signer.exe')
const downloads = path.join(web, 'public', 'downloads')
const out = path.join(web, 'src', 'generated', 'signer.ts')
const name = (version) => `aos-signer-${version}-windows-amd64.exe`
const named = /^aos-signer-(\d+\.\d+\.\d+(?:-[\w.]+)?)-windows-amd64\.exe$/

function sourceVersion() {
  if (process.env.AOS_SIGNER_VERSION) return process.env.AOS_SIGNER_VERSION
  const file = path.join(signer, 'internal', 'core', 'core.go')
  if (!existsSync(file)) return null
  return /const Version = "([^"]+)"/.exec(readFileSync(file, 'utf8'))?.[1] ?? null
}

mkdirSync(downloads, { recursive: true })
mkdirSync(path.dirname(out), { recursive: true })

let file = null
if (existsSync(source)) {
  const version = sourceVersion()
  if (!version) throw new Error('a build of AOS Signer was found, but not its version: set AOS_SIGNER_VERSION')
  file = name(version)
  // one build is offered at a time
  for (const old of readdirSync(downloads)) if (named.test(old) && old !== file) rmSync(path.join(downloads, old))
  copyFileSync(source, path.join(downloads, file))
} else {
  file = readdirSync(downloads).filter((f) => named.test(f)).sort().pop() ?? null
}

let release = null
if (file) {
  const bytes = readFileSync(path.join(downloads, file))
  release = {
    version: named.exec(file)[1],
    file,
    path: `/downloads/${file}`,
    size: statSync(path.join(downloads, file)).size,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  }
  // The repository of AOS Signer lists the same value in its CHECKSUMS file, which the page
  // points to: the site never offers a file whose SHA-256 is not the one listed there.
  const listed = path.join(signer, 'CHECKSUMS')
  if (existsSync(listed)) {
    const line = readFileSync(listed, 'utf8')
      .split(/\r?\n/)
      .map((l) => l.trim().split(/\s+/))
      .find((p) => p.length === 4 && p[3] === file)
    const fix = 'run "node scripts/checksums.mjs" in the repository of AOS Signer, then build again'
    if (!line) throw new Error(`${file} is not in the CHECKSUMS of AOS Signer: ${fix}`)
    if (line[2] !== release.sha256) throw new Error(`${file} has SHA-256 ${release.sha256} here and ${line[2]} in the CHECKSUMS of AOS Signer: ${fix}`)
  }
}

writeFileSync(
  out,
  `// Written by scripts/signer-release.mjs from the file the site offers. Do not edit.
export interface SignerRelease {
  version: string
  file: string
  path: string
  size: number
  sha256: string
}

export const signerRelease: SignerRelease | null = ${JSON.stringify(release, null, 2)}
`,
)
console.log(release ? `AOS Signer ${release.version}: ${release.file}, ${release.size} bytes, sha-256 ${release.sha256}` : 'AOS Signer: no build to offer')
