import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { format, inspect } from 'node:util'

import { Secret, memoryStore } from '../server/secrets.ts'
import { imapProof, smtpProof, type Account } from './proof/clients.ts'
import { makeCerts, type Certs } from './standins/certs.ts'
import { startImap, type ImapStandIn } from './standins/imap.ts'
import { HOST, ownAddress } from './standins/ports.ts'
import { startSmtp, type SmtpStandIn } from './standins/smtp.ts'

/*
 * The canary: a password made up for this run is planted everywhere a password
 * goes (the secret store, an IMAP login, an SMTP login, a refused login, a
 * refused certificate) while every way of printing is captured. It must appear
 * in none of it, nor in what any of those calls return. The bundle test does
 * the same for a separate process's stdout and stderr.
 */

const CANARY = `canary-${crypto.randomUUID()}`
const USER = 'stand-in@example.test'

let certs: Certs
let imapOk: ImapStandIn
let imapRogue: ImapStandIn
let smtpOk: SmtpStandIn

beforeAll(async () => {
  certs = makeCerts()
  imapOk = await startImap({ mode: 'starttls', pair: certs.good, user: USER, pass: CANARY, pushOnIdle: 20 })
  imapRogue = await startImap({ mode: 'tls', pair: certs.rogue, user: USER, pass: CANARY })
  smtpOk = await startSmtp({ mode: 'starttls', pair: certs.good, user: USER, pass: CANARY })
})

afterAll(async () => {
  for (const one of [imapOk, imapRogue, smtpOk]) await one.close()
})

/** Run `work` with stdout, stderr and every console method captured; answer everything printed. */
async function captured(work: () => Promise<unknown>): Promise<{ printed: string; returned: unknown }> {
  const printed: string[] = []
  const out = process.stdout.write.bind(process.stdout)
  const err = process.stderr.write.bind(process.stderr)
  const methods = ['log', 'info', 'warn', 'error', 'debug', 'trace'] as const
  const saved = methods.map((name) => console[name])
  process.stdout.write = ((chunk: unknown) => (printed.push(String(chunk)), true)) as typeof process.stdout.write
  process.stderr.write = ((chunk: unknown) => (printed.push(String(chunk)), true)) as typeof process.stderr.write
  for (const name of methods) console[name] = (...args: unknown[]) => void printed.push(format(...args))
  try {
    const returned = await work()
    return { printed: printed.join('\n'), returned }
  } finally {
    process.stdout.write = out
    process.stderr.write = err
    methods.forEach((name, at) => (console[name] = saved[at]!))
  }
}

function account(standIn: ImapStandIn | SmtpStandIn, pass: string): Account {
  ownAddress([imapOk.server, imapRogue.server, smtpOk.server], HOST, standIn.port)
  return { host: HOST, port: standIn.port, user: USER, pass, ca: certs.ca }
}

describe('the canary password', () => {
  test('a Secret never prints itself, however it is printed', () => {
    const secret = new Secret(CANARY)
    const shown = [String(secret), `${secret}`, JSON.stringify({ secret }), inspect(secret), inspect({ deep: { secret } }), Bun.inspect(secret), format('%s %o %j', secret, secret, { secret })]
    for (const one of shown) expect(one).not.toContain(CANARY)
    expect(secret.reveal()).toBe(CANARY)
  })

  test('the store says nothing of it, kept, taken, missing or removed', async () => {
    const { printed, returned } = await captured(async () => {
      const store = memoryStore()
      const said = [await store.put('a1b2c3d4e5', new Secret(CANARY)), await store.take('a1b2c3d4e5'), await store.take('ffffffffff'), await store.remove('a1b2c3d4e5')]
      console.log(said)
      return said
    })
    expect(printed).not.toContain(CANARY)
    expect(JSON.stringify(returned)).not.toContain(CANARY)
    expect(inspect(returned, { depth: 10 })).not.toContain(CANARY)
  })

  test('logging in to IMAP and SMTP with it prints nothing and returns nothing of it', async () => {
    const { printed, returned } = await captured(async () => [
      await imapProof(account(imapOk, CANARY), { secure: false, idle: true }),
      await smtpProof(account(smtpOk, CANARY), { secure: false }),
    ])
    expect(returned).toEqual([
      { ok: true, detail: { secure: true, before: 1, after: 2 } },
      { ok: true, detail: { accepted: 1 } },
    ])
    expect(printed).not.toContain(CANARY)
    expect(JSON.stringify(returned)).not.toContain(CANARY)
  })

  test('a refused login and a refused certificate print nothing and return nothing of it', async () => {
    const { printed, returned } = await captured(async () => [
      /* The server knows CANARY; the client sends CANARY reversed, which is wrong, and also a secret. */
      await imapProof(account(imapOk, [...CANARY].reverse().join('')), { secure: false, idle: false }),
      await imapProof(account(imapRogue, CANARY), { secure: true, idle: false }),
    ])
    expect((returned as { ok: boolean }[]).map((one) => one.ok)).toEqual([false, false])
    expect(printed).not.toContain(CANARY)
    expect(printed).not.toContain([...CANARY].reverse().join(''))
    expect(JSON.stringify(returned)).not.toContain(CANARY)
  })
})
