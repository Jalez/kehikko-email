import { inspect } from 'node:util'

/**
 * THE secret store: the one file in this module that holds or reaches an
 * account's password. Nothing else reaches a keychain: not Bun's secrets API,
 * not the `security` tool, not Security.framework through Bun's foreign
 * function interface (test/secrets.test.ts holds that).
 *
 * What the person decided (2026-12): an agent with a shell must not be able to
 * read the password silently; macOS asks the person when Email starts. Which
 * way of storing it does that is in docs/secret-store.md, with the evidence,
 * and HAND-TESTS.md is the check only a person can run. Until the person has
 * run it and chosen, this file has the memory double only: no password is
 * written anywhere by this module.
 *
 * Rules every store keeps:
 * - A password is a `Secret`: printing, logging, `JSON.stringify` or inspecting
 *   one shows `[secret]`. `reveal()` is called only where a connection is made.
 * - Every refusal is our own words; no store puts a password, or a system
 *   message that could hold one, in what it says.
 * - Keyed by the account's random id only, never by an address.
 */

const HIDDEN = '[secret]'

/** A password in memory. It never prints itself. */
export class Secret {
  readonly #value: string

  constructor(value: string) {
    if (typeof value !== 'string' || value.length === 0) throw new Error('A password cannot be empty.')
    this.#value = value
  }

  /** The password itself, for the one call that logs in with it. */
  reveal(): string {
    return this.#value
  }

  toString(): string {
    return HIDDEN
  }

  toJSON(): string {
    return HIDDEN
  }

  [inspect.custom](): string {
    return HIDDEN
  }

  /** Bun's console and `Bun.inspect` read this. */
  [Symbol.for('nodejs.util.inspect.custom')](): string {
    return HIDDEN
  }
}

/** An account's random id (design, section 2): the store's only key. */
export type AccountId = string

export const ACCOUNT_ID = /^[a-z0-9]{8,64}$/

export type Taken =
  | { ok: true; secret: Secret }
  | { ok: false; kind: 'missing' | 'denied' | 'unavailable'; why: string }

export type Done = { ok: true } | { ok: false; kind: 'denied' | 'unavailable'; why: string }

export interface SecretStore {
  /** `memory` is the test double; a real store says which kind it is. */
  readonly kind: 'memory'
  put(account: AccountId, secret: Secret): Promise<Done>
  /** On a real store this is the moment macOS asks the person. */
  take(account: AccountId): Promise<Taken>
  remove(account: AccountId): Promise<Done>
}

/** What each refusal says to the person, in words. */
export const SAYS = {
  badId: 'That account is not known here.',
  missing: 'No password is kept for this account. Add it again in Email.',
} as const

/**
 * The test double: passwords in this process's memory, gone when it ends.
 * Never used outside tests and development until a real store is chosen.
 */
export function memoryStore(): SecretStore {
  const kept = new Map<AccountId, Secret>()
  return {
    kind: 'memory',
    async put(account, secret) {
      if (!ACCOUNT_ID.test(account)) return { ok: false, kind: 'unavailable', why: SAYS.badId }
      kept.set(account, secret)
      return { ok: true }
    },
    async take(account) {
      const secret = ACCOUNT_ID.test(account) ? kept.get(account) : undefined
      return secret ? { ok: true, secret } : { ok: false, kind: 'missing', why: SAYS.missing }
    },
    async remove(account) {
      kept.delete(account)
      return { ok: true }
    },
  }
}
