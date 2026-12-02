import { ImapFlow } from 'imapflow'
import nodemailer from 'nodemailer'
import PostalMime from 'postal-mime'

/**
 * What Email will do with its mail libraries, reduced to the proof the first
 * step needs: log in over TLS or mandatory STARTTLS, IDLE until the server says
 * something, refuse a certificate it cannot trust, and parse a message. The
 * same functions run in the test process (test/mail-runtime.test.ts) and, built
 * by `Bun.build --target=bun` the way a release bundle is, in a separate Bun
 * process (test/bundle.test.ts, entry test/proof/run.ts).
 *
 * Every library logger is off. A result carries a library's error CODE and our
 * own words, never its message: a server's text is the server's, and a
 * password must have no path into what is printed (test/canary.test.ts).
 */

export interface Account {
  host: string
  port: number
  user: string
  pass: string
  /** The authority to trust, as PEM. Absent: the system's, which trusts no stand-in. */
  ca?: string
}

export type Outcome = { ok: true; detail?: Record<string, unknown> } | { ok: false; code: string }

/** A failure as a code: a TLS or library code when there is one, `unknown` otherwise. Never a message. */
export function codeOf(error: unknown): string {
  if (error && typeof error === 'object') {
    const value = error as { code?: unknown; responseCode?: unknown; authenticationFailed?: unknown; cause?: unknown }
    if (value.authenticationFailed === true) return 'AUTHENTICATIONFAILED'
    if (typeof value.code === 'string' && value.code) return value.code
    if (value.cause) return codeOf(value.cause)
  }
  return 'unknown'
}

function imapClient(account: Account, secure: boolean): ImapFlow {
  return new ImapFlow({
    host: account.host,
    port: account.port,
    secure,
    /* Mandatory: a server that does not offer STARTTLS is a failure, never a login in the clear. */
    doSTARTTLS: secure ? undefined : true,
    auth: { user: account.user, pass: account.pass },
    tls: { ca: account.ca, minVersion: 'TLSv1.2', rejectUnauthorized: true },
    logger: false,
    emitLogs: false,
    disableAutoIdle: true,
    connectionTimeout: 5000,
    greetingTimeout: 5000,
    socketTimeout: 10000,
  })
}

/** Log in, open INBOX read-only, and (with `idle`) wait in IDLE until the server says a message arrived. */
export async function imapProof(account: Account, options: { secure: boolean; idle: boolean }): Promise<Outcome> {
  const client = imapClient(account, options.secure)
  /* An error event after a refused connection is the same failure, already answered. */
  client.on('error', () => {})
  try {
    await client.connect()
    const mailbox = await client.mailboxOpen('INBOX', { readOnly: true })
    const before = mailbox.exists
    let after = before
    if (options.idle) {
      const arrived = new Promise<number>((done) => client.once('exists', (event: { count: number }) => done(event.count)))
      const idling = client.idle()
      after = await Promise.race([arrived, new Promise<number>((_, fail) => setTimeout(() => fail(Object.assign(new Error('idle'), { code: 'IdleTimeout' })), 5000))])
      await client.logout()
      await idling.catch(() => {})
    } else {
      await client.logout()
    }
    return { ok: true, detail: { secure: client.secureConnection, before, after } }
  } catch (error) {
    client.close()
    return { ok: false, code: codeOf(error) }
  }
}

/** Log in to SMTP over TLS (`secure`) or mandatory STARTTLS, and hand one message to the stand-in. */
export async function smtpProof(account: Account, options: { secure: boolean }): Promise<Outcome> {
  const transport = nodemailer.createTransport({
    host: account.host,
    port: account.port,
    secure: options.secure,
    requireTLS: !options.secure,
    auth: { user: account.user, pass: account.pass },
    tls: { ca: account.ca, minVersion: 'TLSv1.2', rejectUnauthorized: true },
    logger: false,
    debug: false,
    connectionTimeout: 5000,
    greetingTimeout: 5000,
    socketTimeout: 10000,
  })
  try {
    await transport.verify()
    const sent = await transport.sendMail({ from: 'me@example.test', to: 'you@example.test', subject: 'Stand-in', text: 'Only to the stand-in.' })
    return { ok: true, detail: { accepted: sent.accepted.length } }
  } catch (error) {
    return { ok: false, code: codeOf(error) }
  } finally {
    transport.close()
  }
}

/** A message with an encoded subject, a Finnish body and an attachment, parsed. */
export const SAMPLE = [
  'From: =?utf-8?q?S=C3=A4hk=C3=B6posti?= <sender@example.test>',
  'To: you@example.test',
  'Subject: =?utf-8?b?TGFza3UgbWFycmFza3V1bHRh?=',
  'Message-ID: <proof-1@example.test>',
  'MIME-Version: 1.0',
  'Content-Type: multipart/mixed; boundary="b1"',
  '',
  '--b1',
  'Content-Type: text/plain; charset=utf-8',
  'Content-Transfer-Encoding: quoted-printable',
  '',
  'Hyv=C3=A4=C3=A4 p=C3=A4iv=C3=A4=C3=A4.',
  '--b1',
  'Content-Type: application/pdf; name="lasku.pdf"',
  'Content-Disposition: attachment; filename="lasku.pdf"',
  'Content-Transfer-Encoding: base64',
  '',
  'JVBERi0xLjQK',
  '--b1--',
  '',
].join('\r\n')

export async function parseProof(): Promise<Outcome> {
  try {
    const email = await PostalMime.parse(SAMPLE)
    return {
      ok: true,
      detail: {
        subject: email.subject,
        from: email.from?.address,
        text: email.text?.trim(),
        attachments: email.attachments.map((one) => ({ name: one.filename, type: one.mimeType })),
      },
    }
  } catch (error) {
    return { ok: false, code: codeOf(error) }
  }
}
