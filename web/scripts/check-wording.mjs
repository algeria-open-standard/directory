// Holds the texts of the site to two rules of its wording.
//
//   pnpm check:wording
//
// 1. The site says what the project is and what its tools do. It does not
//    speak of public bodies or of the law, and it claims no standing of that
//    kind. The word families below were taken out of the pages; this fails if
//    one comes back in a text of src/i18n or in index.html.
// 2. A text is short, on a public page and in an account alike: no more than MAX_WORDS words.
//
// One part of the first page is the exception to the first rule, on purpose:
// "Where the project stands" says in so many words that the project works
// beside the public framework and takes no role in it. Its keys start with
// POSITION, and they alone may use the words; they keep to the second rule.
//
// A key listed in ALLOWED uses one of the words for a plain fact of the
// product (the legal form of a company, its articles of association, who
// may act for it, and that the formats follow the rules documents are
// written under in Algeria).
import { readFileSync } from 'node:fs'
import path from 'node:path'

const web = path.resolve(import.meta.dirname, '..')
const MAX_WORDS = 25

const FAMILIES = {
  en: [
    /\bpublic bod(y|ies)\b/i,
    /\bpublic (administration|platform|institution)s?\b/i,
    /\bauthorit(y|ies)\b/i,
    /\bauthoris(ed|ation)\b/i,
    /\baccredit/i,
    /\bofficial/i,
    /\blegal(ly)?\b/i,
    /\blaws?\b/i,
    /\bdecrees?\b/i,
    /\bregulat/i,
    /\binstitution(s|al)?\b/i,
    /\bjurist/i,
    /\bsovereign/i,
    /\bnational\b/i,
    /\bgovernment/i,
    /\bministr/i,
    /\bthe State\b/,
    /\bcompetent\b/i,
    /\bcomplian/i,
    /\baudit/i,
    /\btrust services?\b/i,
    /\b26\D{0,3}02\b/,
    /\baffiliated\b/i,
  ],
  ar: [/هيئ(ة|ات) عمومي/, /سلط(ة|ات)/, /رسمي/, /قانون/, /مرسوم|مراسيم/, /وطني/, /حكوم/, /الدولة/, /سياد/, /وزار/, /خدمات الثقة/, /مختص/, /مؤسسات الدولة/, /26\D{0,3}02/],
}
const ALLOWED = new Set(['org.legalForm', 'doc.kind.statutes', 'person.role.hint', 'vision.3.text'])
/** The keys of the one part that says where the project stands. */
const POSITION = 'position.'


const texts = (name) =>
  readFileSync(path.join(web, 'src', 'i18n', name), 'utf8')
    .split('\n')
    .map((line) => /^  '([^']+)': '(.*)',\s*$/.exec(line))
    .filter(Boolean)
    .map(([, key, text]) => ({ key, text: text.replaceAll("\\'", "'") }))

const wrong = []
for (const lang of ['en', 'ar']) {
  for (const { key, text } of texts(`${lang}.ts`)) {
    if (!ALLOWED.has(key) && !key.startsWith(POSITION)) for (const family of FAMILIES[lang]) if (family.test(text)) wrong.push(`${lang}.ts  ${key}: ${family} in "${text}"`)
    const words = text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length
    if (words > MAX_WORDS) wrong.push(`${lang}.ts  ${key}: ${words} words, more than ${MAX_WORDS}`)
  }
}
const page = readFileSync(path.join(web, 'index.html'), 'utf8')
for (const family of FAMILIES.en) if (family.test(page)) wrong.push(`index.html: ${family}`)

if (wrong.length) {
  console.error(wrong.join('\n'))
  console.error(`\n${wrong.length} text(s) to reword`)
  process.exit(1)
}
console.log(`the texts of en.ts, ar.ts and index.html hold to the wording rules (${FAMILIES.en.length} English and ${FAMILIES.ar.length} Arabic word families, ${MAX_WORDS} words at most in a text)`)
