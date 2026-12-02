import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import DOMPurify from 'dompurify'
import { JSDOM } from 'jsdom'

import { imapProof, parseProof, smtpProof, type Account } from './proof/clients.ts'
import { makeCerts, type Certs } from './standins/certs.ts'
import { startImap, type ImapStandIn } from './standins/imap.ts'
import { HOST, ownAddress } from './standins/ports.ts'
import { startSmtp, type SmtpStandIn } from './standins/smtp.ts'

/*
 * The mail libraries, proved in this Bun (the app's: 1.4.4, see README) against
 * stand-in servers on loopback, on OS-assigned ports outside 20000–21999. Never
 * a real account, never the network beyond loopback.
 */

const USER = 'stand-in@example.test'
const PASS = 'stand-in-password'

let certs: Certs
const imap: Record<'tls' | 'starttls' | 'rogue' | 'wrongName', ImapStandIn | null> = { tls: null, starttls: null, rogue: null, wrongName: null }
const smtp: Record<'tls' | 'starttls' | 'rogue', SmtpStandIn | null> = { tls: null, starttls: null, rogue: null }

beforeAll(async () => {
  certs = makeCerts()
  imap.tls = await startImap({ mode: 'tls', pair: certs.good, user: USER, pass: PASS, pushOnIdle: 50 })
  imap.starttls = await startImap({ mode: 'starttls', pair: certs.good, user: USER, pass: PASS, pushOnIdle: 50 })
  imap.rogue = await startImap({ mode: 'tls', pair: certs.rogue, user: USER, pass: PASS })
  imap.wrongName = await startImap({ mode: 'starttls', pair: certs.wrongName, user: USER, pass: PASS })
  smtp.tls = await startSmtp({ mode: 'tls', pair: certs.good, user: USER, pass: PASS })
  smtp.starttls = await startSmtp({ mode: 'starttls', pair: certs.good, user: USER, pass: PASS })
  smtp.rogue = await startSmtp({ mode: 'tls', pair: certs.rogue, user: USER, pass: PASS })
})

afterAll(async () => {
  for (const one of [...Object.values(imap), ...Object.values(smtp)]) await one?.close()
})

/** An account on one of THIS process's stand-ins, or a refusal before anything connects. */
function at(standIn: { port: number } | null, over: Partial<Account> = {}): Account {
  if (!standIn) throw new Error('stand-in not started')
  const servers = [...Object.values(imap), ...Object.values(smtp)].flatMap((one) => (one ? [one.server] : []))
  ownAddress(servers, HOST, standIn.port)
  return { host: HOST, port: standIn.port, user: USER, pass: PASS, ca: certs.ca, ...over }
}

describe('the runtime', () => {
  test('is the Bun the app ships', () => {
    expect(Bun.version).toBe('1.4.4')
  })
})

describe('imapflow', () => {
  test('logs in over TLS, opens INBOX and hears a new message in IDLE', async () => {
    const said = await imapProof(at(imap.tls), { secure: true, idle: true })
    expect(said).toEqual({ ok: true, detail: { secure: true, before: 1, after: 2 } })
    expect(imap.tls!.seen.idles).toBe(1)
    expect(imap.tls!.seen.done).toBe(1)
  })

  test('upgrades with STARTTLS before it logs in, and IDLEs', async () => {
    const said = await imapProof(at(imap.starttls), { secure: false, idle: true })
    expect(said).toEqual({ ok: true, detail: { secure: true, before: 1, after: 2 } })
    expect(imap.starttls!.seen.tlsUpgrades).toBe(1)
    expect(imap.starttls!.seen.plainLogins).toBe(0)
  })

  test('refuses a server whose certificate no trusted authority signed, before logging in', async () => {
    const said = await imapProof(at(imap.rogue), { secure: true, idle: false })
    expect(said.ok).toBe(false)
    expect(imap.rogue!.seen.logins + imap.rogue!.seen.failedLogins).toBe(0)
  })

  test('refuses a stand-in certificate when only the system authorities are trusted', async () => {
    const said = await imapProof(at(imap.tls, { ca: undefined }), { secure: true, idle: false })
    expect(said.ok).toBe(false)
  })

  test('refuses, after STARTTLS, a certificate for another name', async () => {
    const said = await imapProof(at(imap.wrongName), { secure: false, idle: false })
    expect(said).toEqual({ ok: false, code: 'ERR_TLS_CERT_ALTNAME_INVALID' })
    expect(imap.wrongName!.seen.logins + imap.wrongName!.seen.plainLogins).toBe(0)
  })

  test('says a wrong password as a code', async () => {
    const said = await imapProof(at(imap.tls, { pass: 'not-it' }), { secure: true, idle: false })
    expect(said).toEqual({ ok: false, code: 'AUTHENTICATIONFAILED' })
  })
})

describe('nodemailer', () => {
  test('logs in over TLS and hands a message to the stand-in', async () => {
    expect(await smtpProof(at(smtp.tls), { secure: true })).toEqual({ ok: true, detail: { accepted: 1 } })
    /* Two logins: verify() and the send each open a connection. Both were over TLS. */
    expect(smtp.tls!.seen.secureAtLogin).toEqual([true, true])
    expect(smtp.tls!.seen.messages).toBe(1)
  })

  test('upgrades with STARTTLS before it logs in', async () => {
    expect(await smtpProof(at(smtp.starttls), { secure: false })).toEqual({ ok: true, detail: { accepted: 1 } })
    expect(smtp.starttls!.seen.secureAtLogin).toEqual([true, true])
    expect(smtp.starttls!.seen.messages).toBe(1)
  })

  test('refuses an untrusted certificate, before logging in', async () => {
    const said = await smtpProof(at(smtp.rogue), { secure: true })
    expect(said.ok).toBe(false)
    expect(smtp.rogue!.seen.logins + smtp.rogue!.seen.failedLogins).toBe(0)
  })
})

describe('postal-mime', () => {
  test('parses encoded headers, a quoted-printable body and an attachment', async () => {
    expect(await parseProof()).toEqual({
      ok: true,
      detail: {
        subject: 'Lasku marraskuulta',
        from: 'sender@example.test',
        text: 'Hyvää päivää.',
        attachments: [{ name: 'lasku.pdf', type: 'application/pdf' }],
      },
    })
  })
})

/*
 * DOMPurify runs in the page, in the app's WebKit, which no test here can start
 * (HAND-TESTS.md checks it there). It is proved under jsdom, DOMPurify's own
 * test DOM. NOT under happy-dom, the DOM the page tests use: there it reported
 * itself supported and returned `<script>` untouched (measured with happy-dom
 * 20.14.6), so a sanitiser test must never run on happy-dom.
 */
describe('DOMPurify', () => {
  const purify = DOMPurify(new JSDOM('').window as unknown as Parameters<typeof DOMPurify>[0])

  test('takes scripts, handlers, forms and SVG out of mail HTML', () => {
    expect(purify.isSupported).toBe(true)
    const clean = purify.sanitize('<p onclick="x()">Hi<script>alert(1)</script><img src=x onerror=alert(1)><form><input></form><svg><circle/></svg></p>', {
      FORBID_TAGS: ['form', 'input', 'svg', 'style', 'meta', 'object'],
    })
    /* The empty <p> is HTML's own parsing: a <form> closes an open <p>. */
    expect(clean).toBe('<p>Hi<img src="x"></p><p></p>')
  })

  test('happy-dom is not a DOM to sanitise in: the reason the test above uses jsdom', () => {
    const onHappyDom = DOMPurify(window as unknown as Parameters<typeof DOMPurify>[0]).sanitize('<p>Hi<script>alert(1)</script></p>')
    expect(onHappyDom).toContain('<script>')
  })
})
