import { manifestSchema, type Manifest } from 'kehikot-module-protocol'
import { establishBuild, mintTicket, type Reply } from 'kehikot-module-protocol/serve'

import { DECLARED, ID, VERSION } from './manifest.ts'

/**
 * Every door but the page, as one function: `answer` takes a request and returns
 * a status and a body, or `null` for "not ours, let the page server have it".
 * `doors()` in vite.config.ts and `run` in serve.ts are the only things that
 * touch a socket, which is what lets the tests call this directly.
 *
 * 0.1.0, step 1: the health check and nothing else. The account doors come
 * with the account store; every page route will carry the ticket, GETs
 * included (design, section 5), because mail is not a thing to read off
 * loopback without it.
 */

/**
 * The ticket a page request has to carry. Minted per process and printed into
 * `/app`, so only this module's own page holds it: loopback is a fence around
 * the machine, not around the programs on it.
 */
export const TICKET = mintTicket()

/** What this process is built from, and when it started: in the manifest, `/healthz`, the page and every answer. */
export const BUILD = establishBuild({ version: VERSION, dir: import.meta.dirname })

/** The manifest as served. */
export const MANIFEST: Manifest = manifestSchema.parse(DECLARED)

const ok = (body: unknown): Reply => ({ status: 200, body })
const bad = (why: string, status = 400): Reply => ({ status, body: { ok: false, error: why } })

/** Which paths are this module's, not the page server's. */
export function ours(path: string): boolean {
  return path === '/healthz' || path.startsWith('/api/')
}

export async function answer(
  method: string,
  path: string,
  _query: URLSearchParams,
  _body: Record<string, unknown> | null,
  _ticket: string | null,
): Promise<Reply | null> {
  if (path === '/healthz' && method === 'GET') return ok({ ok: true, id: ID, version: VERSION })
  /* An unknown path under /api/ is ours to refuse, not the page server's to serve as a file. */
  if (path.startsWith('/api/')) return bad('Not here.', 404)
  return null
}
