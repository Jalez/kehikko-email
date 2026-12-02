import { createServer as createPlainServer, type Server, type Socket } from 'node:net'
import { TLSSocket, createSecureContext } from 'node:tls'

import type { Pair } from './certs.ts'
import { HOST, listenFree } from './ports.ts'

/**
 * A stand-in IMAP server, just enough of RFC 9051/3501 for a client to greet,
 * upgrade, log in, open INBOX, IDLE and log out. Loopback only, on a port the
 * OS assigns (ports.ts). It keeps no log: what it saw is counted, never what
 * was typed, so a password cannot end up in test output through it.
 *
 * - `tls`: TLS from the first byte (port 993's way).
 * - `starttls`: plain text until STARTTLS, and LOGINDISABLED before it, so a
 *   login in the clear is refused and counted.
 */
export interface ImapStandIn {
  port: number
  server: Server
  /** What happened, as counts and booleans only. */
  seen: { connections: number; tlsUpgrades: number; logins: number; plainLogins: number; failedLogins: number; idles: number; done: number }
  /** Tell every client in IDLE that INBOX now holds `exists` messages. */
  push(exists: number): void
  close(): Promise<void>
}

export interface ImapOptions {
  mode: 'tls' | 'starttls'
  pair: Pair
  user: string
  pass: string
  /** When set, a client that enters IDLE is told of one more message this many ms later. */
  pushOnIdle?: number
}

type Conn = { socket: Socket; secure: boolean; buffer: string; idleTag: string | null; authed: boolean }

/** The words of a command line: atoms and quoted strings (with \\ and \" escapes). */
export function words(line: string): string[] {
  const out: string[] = []
  let at = 0
  while (at < line.length) {
    if (line[at] === ' ') {
      at++
      continue
    }
    if (line[at] === '"') {
      let word = ''
      at++
      while (at < line.length && line[at] !== '"') {
        if (line[at] === '\\') at++
        word += line[at] ?? ''
        at++
      }
      at++
      out.push(word)
      continue
    }
    const end = line.indexOf(' ', at)
    out.push(line.slice(at, end === -1 ? undefined : end))
    at = end === -1 ? line.length : end
  }
  return out
}

export async function startImap(options: ImapOptions): Promise<ImapStandIn> {
  const context = createSecureContext({ key: options.pair.key, cert: options.pair.cert, minVersion: 'TLSv1.2' })
  const seen = { connections: 0, tlsUpgrades: 0, logins: 0, plainLogins: 0, failedLogins: 0, idles: 0, done: 0 }
  const conns = new Set<Conn>()
  let exists = 1

  const capabilities = (conn: Conn) =>
    conn.authed ? 'IMAP4rev1 IDLE' : conn.secure ? 'IMAP4rev1 IDLE' : 'IMAP4rev1 IDLE STARTTLS LOGINDISABLED'

  function attach(conn: Conn): void {
    conn.socket.setEncoding('utf8')
    conn.socket.on('data', (chunk: string) => {
      conn.buffer += chunk
      let end: number
      while ((end = conn.buffer.indexOf('\r\n')) !== -1) {
        const line = conn.buffer.slice(0, end)
        conn.buffer = conn.buffer.slice(end + 2)
        if (handle(conn, line) === 'upgraded') return
      }
    })
    conn.socket.on('error', () => {})
    conn.socket.on('close', () => conns.delete(conn))
  }

  const send = (conn: Conn, line: string) => conn.socket.write(`${line}\r\n`)

  function handle(conn: Conn, line: string): 'upgraded' | void {
    if (conn.idleTag) {
      if (line.toUpperCase() === 'DONE') {
        seen.done++
        send(conn, `${conn.idleTag} OK IDLE terminated`)
        conn.idleTag = null
      }
      return
    }
    const [tag = '*', name = '', ...args] = words(line)
    const command = name.toUpperCase()
    switch (command) {
      case 'CAPABILITY':
        send(conn, `* CAPABILITY ${capabilities(conn)}`)
        send(conn, `${tag} OK CAPABILITY completed`)
        return
      case 'NOOP':
        send(conn, `${tag} OK NOOP completed`)
        return
      case 'STARTTLS': {
        if (conn.secure || options.mode !== 'starttls') {
          send(conn, `${tag} BAD STARTTLS not available`)
          return
        }
        send(conn, `${tag} OK Begin TLS negotiation now`)
        /* The plain socket stops being read here; the TLS socket wrapping it takes over. */
        conn.socket.removeAllListeners('data')
        const secure = new TLSSocket(conn.socket, { isServer: true, secureContext: context })
        secure.once('secure', () => seen.tlsUpgrades++)
        const upgraded: Conn = { socket: secure, secure: true, buffer: '', idleTag: null, authed: false }
        conns.delete(conn)
        conns.add(upgraded)
        attach(upgraded)
        return 'upgraded'
      }
      case 'LOGIN': {
        if (!conn.secure) {
          seen.plainLogins++
          send(conn, `${tag} NO [PRIVACYREQUIRED] Log in only over TLS`)
          return
        }
        if (args[0] === options.user && args[1] === options.pass) {
          seen.logins++
          conn.authed = true
          send(conn, `${tag} OK [CAPABILITY ${capabilities(conn)}] Logged in`)
        } else {
          seen.failedLogins++
          send(conn, `${tag} NO [AUTHENTICATIONFAILED] Invalid credentials`)
        }
        return
      }
      case 'LIST':
      case 'LSUB':
        if (!conn.authed) return void send(conn, `${tag} NO Log in first`)
        /* `LIST "" ""` asks for the delimiter; anything else is answered with INBOX alone. */
        if (args[1] === '') send(conn, `* ${command} (\\Noselect) "/" ""`)
        else send(conn, `* ${command} (\\HasNoChildren) "/" INBOX`)
        send(conn, `${tag} OK ${command} completed`)
        return
      case 'SELECT':
      case 'EXAMINE':
        if (!conn.authed) return void send(conn, `${tag} NO Log in first`)
        send(conn, '* FLAGS (\\Answered \\Flagged \\Deleted \\Seen \\Draft)')
        send(conn, '* OK [PERMANENTFLAGS ()] No permanent flags')
        send(conn, `* ${exists} EXISTS`)
        send(conn, '* OK [UIDVALIDITY 1700000000] UIDs valid')
        send(conn, `* OK [UIDNEXT ${exists + 1}] Predicted next UID`)
        send(conn, `${tag} OK [READ-ONLY] ${command} completed`)
        return
      case 'IDLE':
        if (!conn.authed) return void send(conn, `${tag} NO Log in first`)
        seen.idles++
        conn.idleTag = tag
        send(conn, '+ idling')
        if (options.pushOnIdle !== undefined) {
          setTimeout(() => {
            if (!conn.idleTag) return
            exists++
            send(conn, `* ${exists} EXISTS`)
          }, options.pushOnIdle)
        }
        return
      case 'LOGOUT':
        send(conn, '* BYE Logging out')
        send(conn, `${tag} OK LOGOUT completed`)
        conn.socket.end()
        return
      default:
        send(conn, `${tag} BAD Not supported here`)
    }
  }

  function greet(socket: Socket, secure: boolean): void {
    seen.connections++
    const conn: Conn = { socket, secure, buffer: '', idleTag: null, authed: false }
    conns.add(conn)
    attach(conn)
    send(conn, `* OK [CAPABILITY ${capabilities(conn)}] Stand-in ready`)
  }

  /*
   * One plain server for both modes, as smtp-server does it: in `tls` mode each
   * connection is wrapped in a server-side TLSSocket at once, and greeted once
   * the handshake is done. A refused handshake (the client did not trust us) is
   * the client's success: the socket is dropped, nothing is thrown.
   */
  const server: Server = createPlainServer((socket) => {
    if (options.mode === 'starttls') return greet(socket, false)
    const secure = new TLSSocket(socket, { isServer: true, secureContext: context })
    secure.on('error', () => secure.destroy())
    secure.once('secure', () => greet(secure, true))
  })
  const port = await listenFree(server)

  return {
    port,
    server,
    seen,
    push(next) {
      exists = next
      for (const conn of conns) if (conn.idleTag) send(conn, `* ${next} EXISTS`)
    },
    close: () =>
      new Promise<void>((done) => {
        for (const conn of conns) conn.socket.destroy()
        server.close(() => done())
      }),
  }
}

export { HOST }
