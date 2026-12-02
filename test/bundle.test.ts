import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { JSDOM } from 'jsdom'

import { makeCerts, type Certs } from './standins/certs.ts'
import { startImap, type ImapStandIn } from './standins/imap.ts'
import { HOST, ownAddress } from './standins/ports.ts'
import { startSmtp, type SmtpStandIn } from './standins/smtp.ts'

/*
 * The mail libraries in a BUILT bundle, run by the app's Bun in a separate
 * process from a folder with no node_modules: `Bun.build` with the options
 * `kehikot-bundle build` uses for a release's server (target bun, esm, one
 * file), and a browser build of the page's sanitiser. Stand-ins as in
 * mail-runtime.test.ts: loopback, OS-assigned ports outside 20000–21999.
 *
 * The password the probe is given is a canary: neither the probe's output nor
 * its errors may contain it (the same rule as canary.test.ts).
 */

const ROOT = join(import.meta.dirname, '..')
const USER = 'stand-in@example.test'
const CANARY = `canary-${crypto.randomUUID()}`

let certs: Certs
let out: string
const imap: ImapStandIn[] = []
const smtp: SmtpStandIn[] = []

beforeAll(async () => {
  certs = makeCerts()
  out = mkdtempSync(join(tmpdir(), 'kehikko-email-bundle-'))
  imap.push(await startImap({ mode: 'tls', pair: certs.good, user: USER, pass: CANARY, pushOnIdle: 50 }))
  imap.push(await startImap({ mode: 'starttls', pair: certs.good, user: USER, pass: CANARY, pushOnIdle: 50 }))
  imap.push(await startImap({ mode: 'tls', pair: certs.rogue, user: USER, pass: CANARY }))
  imap.push(await startImap({ mode: 'starttls', pair: certs.wrongName, user: USER, pass: CANARY }))
  smtp.push(await startSmtp({ mode: 'tls', pair: certs.good, user: USER, pass: CANARY }))
  smtp.push(await startSmtp({ mode: 'starttls', pair: certs.good, user: USER, pass: CANARY }))
  smtp.push(await startSmtp({ mode: 'tls', pair: certs.rogue, user: USER, pass: CANARY }))
})

afterAll(async () => {
  for (const one of [...imap, ...smtp]) await one.close()
  rmSync(out, { recursive: true, force: true })
})

/** Run a file with this Bun (the app's) from `cwd`, the plan on stdin; answer what it printed. */
function runBun(file: string, cwd: string, stdin: string): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((done, fail) => {
    /* A scratch HOME and no inherited app environment: the probe reaches nothing of the person's. */
    const child = spawn(process.execPath, [file], { cwd, env: { PATH: process.env.PATH ?? '', HOME: cwd, NO_COLOR: '1' }, stdio: ['pipe', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk) => (stdout += chunk))
    child.stderr.on('data', (chunk) => (stderr += chunk))
    child.on('error', fail)
    const timer = setTimeout(() => child.kill('SIGKILL'), 60_000)
    child.on('close', (code) => {
      clearTimeout(timer)
      done({ code, stdout, stderr })
    })
    child.stdin.end(stdin)
  })
}

describe('the server bundle', () => {
  test('builds to one self-contained file, as kehikot-bundle needs', async () => {
    const built = await Bun.build({ entrypoints: [join(ROOT, 'test/proof/run.ts')], outdir: out, target: 'bun', format: 'esm', naming: '[name].[ext]' })
    expect(built.success).toBe(true)
    expect(built.outputs.map((one) => one.kind)).toEqual(['entry-point'])
    expect(readdirSync(out)).toEqual(['run.js'])
    expect(existsSync(join(out, 'node_modules'))).toBe(false)
    /* All four libraries are inside it, not imported from a node_modules. */
    const text = readFileSync(join(out, 'run.js'), 'utf8')
    expect(text).not.toMatch(/from\s*["'](?:imapflow|nodemailer|postal-mime|pino)["']/)
  }, 60_000)

  test('run by the app\'s Bun from a folder with no node_modules: TLS, STARTTLS, IDLE, refusals, parsing', async () => {
    const servers = [...imap, ...smtp].map((one) => one.server)
    for (const one of [...imap, ...smtp]) ownAddress(servers, HOST, one.port)
    const plan = {
      host: HOST,
      user: USER,
      pass: CANARY,
      ca: certs.ca,
      imap: { tls: imap[0]!.port, starttls: imap[1]!.port, rogue: imap[2]!.port, wrongName: imap[3]!.port },
      smtp: { tls: smtp[0]!.port, starttls: smtp[1]!.port, rogue: smtp[2]!.port },
    }
    const ran = await runBun(join(out, 'run.js'), out, JSON.stringify(plan))
    expect(ran.stderr).toBe('')
    expect(ran.code).toBe(0)
    expect(ran.stdout).not.toContain(CANARY)
    expect(ran.stderr).not.toContain(CANARY)
    const said = JSON.parse(ran.stdout) as Record<string, { ok: boolean; code?: string; detail?: Record<string, unknown> } | string>
    expect(said.bun).toBe('1.4.4')
    expect(said.imapTls).toEqual({ ok: true, detail: { secure: true, before: 1, after: 2 } })
    expect(said.imapStarttls).toEqual({ ok: true, detail: { secure: true, before: 1, after: 2 } })
    expect((said.imapRogue as { ok: boolean }).ok).toBe(false)
    expect((said.imapSystemOnly as { ok: boolean }).ok).toBe(false)
    expect(said.imapWrongName).toEqual({ ok: false, code: 'ERR_TLS_CERT_ALTNAME_INVALID' })
    expect(said.imapWrongPass).toEqual({ ok: false, code: 'AUTHENTICATIONFAILED' })
    expect(said.smtpTls).toEqual({ ok: true, detail: { accepted: 1 } })
    expect(said.smtpStarttls).toEqual({ ok: true, detail: { accepted: 1 } })
    expect((said.smtpRogue as { ok: boolean }).ok).toBe(false)
    expect((said.parse as { detail?: Record<string, unknown> }).detail?.subject).toBe('Lasku marraskuulta')
    /* No stand-in saw a login in the clear, and no untrusted one saw a login at all. */
    expect(imap[1]!.seen.plainLogins).toBe(0)
    expect(imap[2]!.seen.logins + imap[2]!.seen.failedLogins).toBe(0)
    expect(imap[3]!.seen.logins + imap[3]!.seen.plainLogins).toBe(0)
    expect(smtp[2]!.seen.logins + smtp[2]!.seen.failedLogins).toBe(0)
  }, 60_000)
})

describe('the page bundle', () => {
  test('carries DOMPurify for the browser, and it sanitises there', async () => {
    const built = await Bun.build({ entrypoints: [join(ROOT, 'test/proof/page.ts')], target: 'browser', format: 'iife', minify: true })
    expect(built.success).toBe(true)
    const code = await built.outputs[0]!.text()
    const { window } = new JSDOM('<!doctype html><body></body>', { runScripts: 'outside-only' })
    window.eval(code)
    const sanitize = (window as unknown as { emailSanitize: (html: string) => string }).emailSanitize
    expect(sanitize('<a href="javascript:alert(1)" onmouseover="x()">link</a><script>alert(1)</script><style>*{}</style>')).toBe('<a>link</a>')
    window.close()
  }, 60_000)
})
