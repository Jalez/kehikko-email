import type { Server } from 'node:net'

/**
 * Where a stand-in may listen: loopback, on a port the OS picks. Never one of
 * 20000–21999, which this computer's modules use; an OS-assigned port there is
 * given back and another asked for.
 */
export const HOST = '127.0.0.1'
export const RESERVED = { from: 20000, to: 21999 } as const

export function reserved(port: number): boolean {
  return port >= RESERVED.from && port <= RESERVED.to
}

/** Listen on a port the OS assigns, outside the reserved range, and answer it. */
export async function listenFree(server: Server, tries = 20): Promise<number> {
  for (let i = 0; i < tries; i++) {
    await new Promise<void>((done, fail) => {
      server.once('error', fail)
      server.listen(0, HOST, () => {
        server.off('error', fail)
        done()
      })
    })
    const address = server.address()
    const port = address && typeof address === 'object' ? address.port : 0
    if (port && !reserved(port)) return port
    await new Promise<void>((done) => server.close(() => done()))
  }
  throw new Error('No free port outside 20000–21999 was given.')
}

/**
 * The guard every test connects through: an address is used only when it is
 * loopback and a server THIS process opened is listening on it. A port somebody
 * else holds (another program, the person's app) is refused before a byte is sent.
 */
export function ownAddress(servers: readonly Server[], host: string, port: number): void {
  if (host !== HOST) throw new Error(`Refused ${host}: stand-ins are loopback only.`)
  if (reserved(port)) throw new Error(`Refused port ${port}: 20000–21999 belong to this computer's modules.`)
  const mine = servers.some((server) => {
    const address = server.listening ? server.address() : null
    return address !== null && typeof address === 'object' && address.port === port
  })
  if (!mine) throw new Error(`Refused ${host}:${port}: no server of this process is listening there.`)
}
