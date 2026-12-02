#!/usr/bin/env bun
import { imapProof, parseProof, smtpProof, type Account, type Outcome } from './clients.ts'

/**
 * The entry test/bundle.test.ts builds with `Bun.build --target=bun` (as
 * `kehikot-bundle` builds a release's server) and runs in a separate Bun, from
 * a folder with no node_modules. It reads where the stand-ins are from stdin as
 * JSON (never argv: a password in argv is visible to every process on the
 * machine) and prints one JSON line of outcomes. It prints nothing else.
 */
interface Plan {
  host: string
  user: string
  pass: string
  ca: string
  imap: { tls: number; starttls: number; rogue: number; wrongName: number }
  smtp: { tls: number; starttls: number; rogue: number }
}

const plan = JSON.parse(await Bun.stdin.text()) as Plan
const account = (port: number, over: Partial<Account> = {}): Account => ({ host: plan.host, port, user: plan.user, pass: plan.pass, ca: plan.ca, ...over })

const said: Record<string, Outcome | string> = {
  bun: Bun.version,
  imapTls: await imapProof(account(plan.imap.tls), { secure: true, idle: true }),
  imapStarttls: await imapProof(account(plan.imap.starttls), { secure: false, idle: true }),
  imapRogue: await imapProof(account(plan.imap.rogue), { secure: true, idle: false }),
  imapSystemOnly: await imapProof(account(plan.imap.tls, { ca: undefined }), { secure: true, idle: false }),
  imapWrongName: await imapProof(account(plan.imap.wrongName), { secure: false, idle: false }),
  imapWrongPass: await imapProof(account(plan.imap.tls, { pass: 'not-it' }), { secure: true, idle: false }),
  smtpTls: await smtpProof(account(plan.smtp.tls), { secure: true }),
  smtpStarttls: await smtpProof(account(plan.smtp.starttls), { secure: false }),
  smtpRogue: await smtpProof(account(plan.smtp.rogue), { secure: true }),
  parse: await parseProof(),
}

process.stdout.write(`${JSON.stringify(said)}\n`)
