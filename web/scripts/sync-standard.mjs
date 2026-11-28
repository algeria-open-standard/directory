// Copies from the repository of the standard the vocabularies whose codes the
// browser reader checks (src/lib/aos/vocab). Run it when a vocabulary of the
// standard changes; `pnpm check:examples` fails while the copies are stale.
//
//   pnpm sync:standard
//
// The repository of the standard is expected beside this one; AOS_STANDARD
// names another place.
import { copyFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'

const web = path.resolve(import.meta.dirname, '..')
const standard = process.env.AOS_STANDARD ?? path.resolve(web, '..', '..', 'algeria-open-standard')

/** The copies kept by the reader, and the file of the standard each one follows. */
export const VOCABULARIES = {
  'hr-pay-elements.json': 'formats/hr/vocab/pay-elements.json',
  'hr-document-kinds.json': 'formats/hr/vocab/document-kinds.json',
}

if (import.meta.filename === path.resolve(process.argv[1] ?? '')) {
  const to = path.join(web, 'src', 'lib', 'aos', 'vocab')
  mkdirSync(to, { recursive: true })
  for (const [copy, source] of Object.entries(VOCABULARIES)) {
    copyFileSync(path.join(standard, source), path.join(to, copy))
    console.log(`${source} -> src/lib/aos/vocab/${copy}`)
  }
}
