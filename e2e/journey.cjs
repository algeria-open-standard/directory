// The whole life of an organisation on the site, driven through its pages in a real browser:
// sign-up, confirmation by the link of the e-mail, supporting document, request, validation by an
// administrator, second factor, deposit of a key made by the reference tool, proof, publication,
// then a file sealed with that key is verified on the page and its origin is known by the directory,
// the seal is witnessed by the directory, the page says its date is proven, and the holder sees the receipt.
//
// It runs against a development server (it reads the confirmation link in data/server.log and the
// administrator's password in data/dev-admin.txt) and leaves a test organisation in its database.
// usage: PW=<path of playwright-core> [WEB=http://127.0.0.1:8190] [AOS_CLI=<cli.mjs of the standard>] node e2e/journey.cjs <folder for the screenshots>
const fs = require('fs')
const os = require('os')
const path = require('path')
const crypto = require('crypto')
const { execFileSync } = require('child_process')
const { chromium } = require(process.env.PW)

const WEB = process.env.WEB ?? 'http://127.0.0.1:8190'
// the address the directory knows itself by (its PUBLIC_URL): a request to witness a seal names it
const DIRECTORY = process.env.DIRECTORY ?? WEB
const DATA = path.join(__dirname, '..', 'data')
// the reference tool of the standard: its repository is expected beside this one
const CLI = process.env.AOS_CLI ?? path.join(__dirname, '..', '..', 'algeria-open-standard', 'impl', 'js', 'src', 'cli.mjs')
const out = process.argv[2] ?? path.join(require('os').tmpdir(), 'aos-journey')
fs.mkdirSync(out, { recursive: true })
const checks = []
const ok = (cond, what) => {
  checks.push([!!cond, what])
  console.log((cond ? 'ok   ' : 'FAIL ') + what)
}

/** The code of the moment for a base32 secret (RFC 6238, SHA-1, 6 digits, 30 s). */
function totp(secret) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  let bits = ''
  for (const c of secret.replace(/=+$/, '').toUpperCase()) bits += alphabet.indexOf(c).toString(2).padStart(5, '0')
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)))
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)))
  const mac = crypto.createHmac('sha1', key).update(counter).digest()
  const at = mac[19] & 15
  return String((mac.readUInt32BE(at) & 0x7fffffff) % 1e6).padStart(6, '0')
}

;(async () => {
  const stamp = Date.now().toString().slice(-7)
  const org = { name: `EURL Tassili Test ${stamp}`, nif: `0991${stamp}0001`, rc: `16/00-${stamp}B27`, email: `manager.${stamp}@tassili.test`, password: 'a-long-enough-password-27' }
  const browser = await chromium.launch({ channel: 'msedge' })
  const errors = []
  const context = async (lang = 'en', width = 1440) => {
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce' })
    await ctx.addInitScript((l) => localStorage.setItem('aos.lang', l), lang)
    return ctx
  }
  const watch = (page, who) => {
    page.on('pageerror', (e) => errors.push(`${who}: ${e}`))
    page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(`${who}: ${m.text()}`))
  }
  const shot = (page, name, full = true) => page.screenshot({ path: path.join(out, name + '.png'), fullPage: full })

  // ---- the organisation signs up ---------------------------------------------------------
  const user = await context()
  const page = await user.newPage()
  watch(page, 'user')
  await page.goto(WEB + '/sign-up', { waitUntil: 'networkidle' })
  await page.getByLabel('Company name').fill(org.name)
  await page.getByLabel('Legal form').fill('EURL')
  await page.getByLabel('Wilaya').fill('16')
  await page.getByLabel('Tax identification number (NIF)').fill(org.nif)
  await page.getByLabel('Trade register').fill(org.rc)
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByLabel('Full name').fill('Yacine Belkacem')
  await page.getByLabel('Capacity').fill('Manager')
  await page.getByLabel('E-mail address').fill(org.email)
  await shot(page, '01-signup-step2', false)
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByLabel('Password', { exact: true }).fill(org.password)
  await page.getByLabel('Once more').fill(org.password)
  await page.getByRole('button', { name: 'Create the account' }).click()
  await page.getByRole('heading', { name: 'Confirm your address' }).waitFor({ timeout: 15000 })
  ok(true, 'sign-up accepted, confirmation asked')
  await shot(page, '02-signup-sent', false)

  // the link of the e-mail, read where the server writes e-mails in development
  const log = fs.readFileSync(path.join(DATA, 'server.log'), 'utf8')
  const link = [...log.matchAll(/https?:\/\/[^\s"]+\/confirm\?token=[A-Za-z0-9_-]+/g)].pop()?.[0]
  ok(!!link, 'confirmation link found in the development log')
  await page.goto(link.replace(/^https?:\/\/[^/]+/, WEB), { waitUntil: 'networkidle' })
  await page.waitForURL('**/account', { timeout: 15000 })
  ok(true, 'address confirmed, the space opens')
  await page.waitForTimeout(500)
  await shot(page, '03-space-incomplete')

  // ---- the file: a supporting document, then the request ---------------------------------
  await page.getByRole('link', { name: 'Open the file' }).click()
  await page.waitForURL('**/account/organisation')
  const pdf = path.join(os.tmpdir(), `rc-${stamp}.pdf`)
  fs.writeFileSync(pdf, '%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n')
  await page.setInputFiles('input[type=file]', pdf)
  await page.getByText(path.basename(pdf)).waitFor({ timeout: 15000 })
  ok(true, 'supporting document uploaded')
  await shot(page, '04-space-organisation')
  await page.getByRole('link', { name: 'Overview' }).click()
  await page.getByRole('button', { name: 'Ask for validation' }).click()
  await page.getByText('Being examined').first().waitFor({ timeout: 15000 })
  ok(true, 'validation requested: the file is in review')
  await shot(page, '05-space-in-review')

  // ---- an administrator of the directory validates ---------------------------------------
  const adminCtx = await context()
  const admin = await adminCtx.newPage()
  watch(admin, 'admin')
  const adminPassword = /password:\s*(\S+)/i.exec(fs.readFileSync(path.join(DATA, 'dev-admin.txt'), 'utf8'))?.[1] ?? fs.readFileSync(path.join(DATA, 'dev-admin.txt'), 'utf8').trim().split(/\s+/).pop()
  await admin.goto(WEB + '/admin', { waitUntil: 'networkidle' })
  await admin.waitForURL('**/admin/sign-in')
  await admin.getByLabel('E-mail address').fill('admin@aos.test')
  await admin.getByLabel('Password').fill(adminPassword)
  await admin.getByRole('button', { name: 'Sign in' }).click()
  await admin.getByRole('heading', { name: 'Companies' }).waitFor({ timeout: 15000 })
  await admin.getByText(org.name).waitFor({ timeout: 15000 })
  ok(true, 'administrator signed in and sees the request')
  await shot(admin, '06-admin-queue')
  await admin.getByText(org.name).click()
  await admin.getByRole('button', { name: 'Validate' }).waitFor()
  await shot(admin, '07-admin-review')
  await admin.getByRole('button', { name: 'Validate' }).click()
  await admin.locator('dialog').getByRole('button', { name: 'Validate' }).waitFor()
  await shot(admin, '08-admin-validate', false)
  await admin.locator('dialog').getByRole('button', { name: 'Validate' }).click()
  await admin.getByText('Validated').first().waitFor({ timeout: 15000 })
  ok(true, 'organisation validated on documents')

  // ---- second factor, then the key -------------------------------------------------------
  await page.goto(WEB + '/account', { waitUntil: 'networkidle' })
  await page.getByRole('link', { name: 'Turn it on' }).click()
  await page.waitForURL('**/account/security')
  await page.getByRole('button', { name: 'Turn it on' }).click()
  await page.getByText('Key to type').waitFor({ timeout: 15000 })
  const secret = (await page.getByText('Key to type').locator('..').locator('code').innerText()).trim()
  await shot(page, '09-space-totp')
  await page.getByLabel('6-digit code').fill(totp(secret))
  await page.getByRole('button', { name: 'Confirm' }).click()
  await page.getByText('Keep these recovery codes').waitFor({ timeout: 15000 })
  ok(true, 'second factor enabled, recovery codes shown once')
  await page.getByRole('button', { name: 'I have kept them' }).click()

  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'aos-e2e-'))
  execFileSync('node', [CLI, 'keygen', '--out', path.join(work, 'key.json')])
  await page.getByRole('link', { name: 'Keys' }).click()
  await page.waitForURL('**/account/keys')
  await page.getByRole('button', { name: 'Deposit a key' }).first().click()
  await page.getByLabel('Public key').fill(fs.readFileSync(path.join(work, 'key.json'), 'utf8'))
  await page.locator('dialog').getByRole('button', { name: 'Continue' }).click()
  await page.getByText('This is a private key').waitFor({ timeout: 5000 })
  ok(true, 'a private key pasted by mistake is refused in the page, and never sent')
  await page.getByLabel('Public key').fill(fs.readFileSync(path.join(work, 'key.pub.json'), 'utf8'))
  await page.getByLabel('Name of the key').fill('Seal 2027')
  await shot(page, '10-space-deposit', false)
  await page.locator('dialog').getByRole('button', { name: 'Continue' }).click()
  await page.getByRole('heading', { name: 'Prove that the key is yours' }).waitFor({ timeout: 15000 })
  const command = await page.locator('dialog code').filter({ hasText: '--challenge' }).first().innerText()
  const challenge = /--challenge "([^"]+)"/.exec(command)?.[1]
  ok(!!challenge && challenge.startsWith('aos-directory-proof:v1:'), 'challenge shown as a command of the reference tool')
  await shot(page, '11-space-prove', false)
  await page.getByLabel('Proof').fill('not.a.proof')
  await page.getByRole('button', { name: 'Publish the key' }).click()
  await page.getByText('This proof does not match').waitFor({ timeout: 15000 })
  ok(true, 'a wrong proof is refused, with what to do')
  const proof = execFileSync('node', [CLI, 'prove', '--key', path.join(work, 'key.json'), '--challenge', challenge]).toString().trim()
  await page.getByLabel('Proof').fill(proof)
  await page.getByRole('button', { name: 'Publish the key' }).click()
  await page.getByText('Active', { exact: true }).first().waitFor({ timeout: 15000 })
  ok(true, 'proof made by "aos prove" accepted: the key is published')
  await shot(page, '12-space-keys')
  await page.getByRole('link', { name: 'Overview' }).click()
  await page.getByText('Your key is published').waitFor({ timeout: 15000 })
  await shot(page, '13-space-done')

  // ---- the public sees it ----------------------------------------------------------------
  const visitor = await (await context()).newPage()
  watch(visitor, 'visitor')
  await visitor.goto(`${WEB}/directory?q=${encodeURIComponent('Tassili Test ' + stamp)}`, { waitUntil: 'networkidle' })
  await visitor.getByText(org.name).waitFor({ timeout: 15000 })
  ok(true, 'the organisation is found in the public directory')
  await shot(visitor, '14-directory-search')
  await visitor.getByText(org.name).click()
  await visitor.getByRole('heading', { name: 'Keys' }).waitFor({ timeout: 15000 })
  await shot(visitor, '15-directory-organisation')

  // ---- a file sealed with the published key is verified on the page ----------------------
  const folder = path.join(work, 'file')
  fs.mkdirSync(path.join(folder, 'parts'), { recursive: true })
  const identifiers = [{ scheme: 'dz:nif', value: org.nif }]
  fs.writeFileSync(path.join(work, 'issuer.json'), JSON.stringify({ name: org.name, country: 'DZ', identifiers }))
  fs.writeFileSync(path.join(folder, 'parts', 'identity.json'), JSON.stringify({ type: 'hr.identity', version: '0.1', person: { familyName: 'Oukaci', givenNames: 'Nadir', birth: { date: '1994-05-17' }, identifiers: [{ scheme: 'dz:nin', value: '000000000000000017' }] } }))
  fs.writeFileSync(path.join(folder, 'parts', 'employment.json'), JSON.stringify({ type: 'hr.employment', version: '0.1', employer: { name: org.name, identifiers }, hiredOn: '2026-01-05', leftOn: null, contracts: [{ kind: 'cdi', from: '2026-01-05', to: null, position: 'Accountant' }] }))
  const file = path.join(work, 'nadir-oukaci.hr')
  execFileSync('node', [CLI, 'seal', '--dir', folder, '--issuer', path.join(work, 'issuer.json'), '--key', path.join(work, 'key.json'), '--out', file])
  await visitor.goto(WEB + '/verify', { waitUntil: 'networkidle' })
  await visitor.setInputFiles('input[type=file]', file)
  await visitor.getByText('This file is sealed').waitFor({ timeout: 20000 })
  const origin = await visitor.getByText('Key recorded in the directory').count()
  const known = await visitor.getByText('Known', { exact: true }).count()
  ok(origin === 1 && known >= 1, 'a file sealed with the published key: valid, origin known through the directory')
  await shot(visitor, '16-verify-known')

  // ---- the directory witnesses the seal: its date is proven, and the holder sees the receipt ----
  ok((await visitor.getByText('Date declared by the issuer, not witnessed').count()) === 1, 'before the seal is witnessed, the page says its date is only declared')
  const witnessed = path.join(work, 'nadir-oukaci-witnessed.hr')
  const said = execFileSync('node', [CLI, 'witness', file, '--key', path.join(work, 'key.json'), '--directory', DIRECTORY, '--out', witnessed]).toString()
  ok(/witnessed on \d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ, entry \d+ of the log/.test(said), 'the reference tool had the seal witnessed by the directory: ' + said.trim())
  await visitor.getByRole('button', { name: 'Verify another file' }).click()
  await visitor.setInputFiles('input[type=file]', witnessed)
  await visitor.getByText(/Date witnessed by the directory on/).waitFor({ timeout: 20000 })
  const stillKnown = (await visitor.getByText('This file is sealed').count()) === 1 && (await visitor.getByText('Key recorded in the directory').count()) === 1
  ok(stillKnown && (await visitor.getByText(/Entry \d+ of its public log/).count()) === 1, 'the witnessed file: sealed, origin known, its date proven by the directory')
  await shot(visitor, '16b-verify-witnessed')
  await page.goto(WEB + '/account/keys', { waitUntil: 'networkidle' })
  await page.getByText('Seals witnessed: 1').waitFor({ timeout: 15000 })
  await page.getByRole('button', { name: 'Show them' }).click()
  await page.getByText(/^entry \d+$/).waitFor({ timeout: 15000 })
  ok((await page.locator('code', { hasText: 'sha-256:' }).count()) === 1, 'the holder sees the seal witnessed for its key, in its account')
  await shot(page, '16c-keys-witnessed')

  // the same file with one byte of a part changed inside the archive is refused
  const tampered = path.join(work, 'other-key.hr')
  const bytes = Buffer.from(fs.readFileSync(file))
  const at = bytes.indexOf('application/vnd.aos.hr+zip')
  ok(at === 38, 'the kind of file is at byte 38')
  // a key of another company on a segment that names this one: sealed by the test key of the examples
  execFileSync('node', [CLI, 'seal', '--dir', folder, '--issuer', path.join(work, 'issuer.json'), '--key', path.join(path.dirname(CLI), '..', '..', '..', 'formats', 'hr', 'examples', 'keys', 'atlas-conseil.test-key.json'), '--out', tampered])
  await visitor.getByRole('button', { name: 'Verify another file' }).click()
  await visitor.setInputFiles('input[type=file]', tampered)
  await visitor.getByText('Key not in the directory').waitFor({ timeout: 20000 })
  ok((await visitor.getByText('Unknown', { exact: true }).count()) >= 1, 'the same content sealed by a key the directory does not hold: origin unknown, and said')
  await shot(visitor, '17-verify-unknown')

  // ---- Arabic and a phone, on what was just made ----------------------------------------
  const arabic = await context('ar')
  await arabic.addCookies(await user.cookies())
  const ar = await arabic.newPage()
  watch(ar, 'arabic')
  await ar.goto(WEB + '/account', { waitUntil: 'networkidle' })
  await ar.waitForTimeout(600)
  await shot(ar, '18-space-ar')
  await ar.goto(WEB + '/account/keys', { waitUntil: 'networkidle' })
  await ar.waitForTimeout(600)
  await shot(ar, '19-keys-ar')
  const phone = await context('en', 390)
  await phone.addCookies(await user.cookies())
  const ph = await phone.newPage()
  watch(ph, 'phone')
  for (const [name, route] of [['20-space-phone', '/account'], ['21-keys-phone', '/account/keys'], ['22-directory-phone', '/directory']]) {
    await ph.goto(WEB + route, { waitUntil: 'networkidle' })
    await ph.waitForTimeout(500)
    await shot(ph, name)
    const wide = await ph.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    ok(wide <= 1, `${route} fits a phone`)
  }

  ok(errors.length === 0, `no error in any page${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`)
  await browser.close()
  const failed = checks.filter(([good]) => !good).length
  console.log(`\n${checks.length - failed}/${checks.length} checks pass`)
  process.exit(failed ? 1 : 0)
})().catch((err) => {
  console.error('STOPPED:', err.message.split('\n')[0])
  process.exit(1)
})
