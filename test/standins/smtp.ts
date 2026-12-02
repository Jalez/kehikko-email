import type { Server } from 'node:net'

import { SMTPServer } from 'smtp-server'

import type { Pair } from './certs.ts'
import { listenFree } from './ports.ts'

/**
 * A stand-in SMTP server: smtp-server (MIT-0, tests only). Loopback, an
 * OS-assigned port, its logger off. It never relays: a message is read to the
 * end and counted, never kept or sent on. Login is refused before TLS
 * (`allowInsecureAuth: false`), so a password cannot cross in the clear.
 */
export interface SmtpStandIn {
  port: number
  server: Server
  seen: { logins: number; failedLogins: number; messages: number; secureAtLogin: boolean[] }
  close(): Promise<void>
}

export async function startSmtp(options: { mode: 'tls' | 'starttls'; pair: Pair; user: string; pass: string }): Promise<SmtpStandIn> {
  const seen: SmtpStandIn['seen'] = { logins: 0, failedLogins: 0, messages: 0, secureAtLogin: [] }
  const smtp = new SMTPServer({
    secure: options.mode === 'tls',
    key: options.pair.key,
    cert: options.pair.cert,
    minVersion: 'TLSv1.2',
    logger: false,
    banner: 'Stand-in',
    authMethods: ['PLAIN', 'LOGIN'],
    allowInsecureAuth: false,
    disabledCommands: [],
    onAuth(auth, session, callback) {
      seen.secureAtLogin.push(Boolean(session.secure))
      if (auth.username === options.user && auth.password === options.pass) {
        seen.logins++
        callback(null, { user: options.user })
      } else {
        seen.failedLogins++
        callback(new Error('Invalid credentials'))
      }
    },
    onData(stream, _session, callback) {
      stream.on('data', () => {})
      stream.on('end', () => {
        seen.messages++
        callback()
      })
    },
  })
  const server = smtp.server as Server
  smtp.on('error', () => {})
  const port = await listenFree(server)
  return { port, server, seen, close: () => new Promise<void>((done) => smtp.close(() => done())) }
}
