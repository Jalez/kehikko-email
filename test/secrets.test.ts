import { describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

import pkg from '../package.json'
import { SAYS, Secret, memoryStore } from '../server/secrets.ts'

const ROOT = join(import.meta.dirname, '..')
const SKIP = new Set(['node_modules', '.git', '.kehikot', 'dist'])

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    if (SKIP.has(entry)) return []
    const path = join(dir, entry)
    return statSync(path).isDirectory() ? sources(path) : /\.(?:ts|tsx|js|mjs|sh)$/.test(entry) ? [relative(ROOT, path)] : []
  })
}

/** Code (not prose) that reaches a keychain: the API, the tool, or a foreign-function door to it. */
const REACHES = /Bun\.secrets|from\s+['"]bun:ffi['"]|\bSecItem[A-Z]\w*\s*\(|\bSecAccessCreate\b|\/usr\/bin\/security|spawn\w*\(\s*\[?\s*['"`]security['"`]|\bexec\w*\(\s*['"`]security\b/

describe('the secret store is one file', () => {
  test('nothing but server/secrets.ts (and the hand-test probe) reaches a keychain', () => {
    const reaching = sources(ROOT).filter((file) => file !== 'test/secrets.test.ts' && REACHES.test(readFileSync(join(ROOT, file), 'utf8')))
    expect(reaching.filter((file) => file !== 'server/secrets.ts' && !file.startsWith('hand/'))).toEqual([])
  })

  test('no code imports the hand-test probe: it is run by a person, never by the module', () => {
    const importing = sources(ROOT).filter((file) => !file.startsWith('hand/') && /from\s+['"][./]*hand\//.test(readFileSync(join(ROOT, file), 'utf8')))
    expect(importing).toEqual([])
  })

  test('the hand-test probe never ships in a release bundle', () => {
    const exclude = (pkg as { kehikot?: { bundle?: { exclude?: string[] } } }).kehikot?.bundle?.exclude ?? []
    expect(exclude).toContain('hand/')
  })

  test('nothing ever asks Bun.secrets for unrestricted access', () => {
    const asking = sources(ROOT).filter((file) => file !== 'test/secrets.test.ts' && /allowUnrestrictedAccess\s*:\s*true/.test(readFileSync(join(ROOT, file), 'utf8')))
    expect(asking).toEqual([])
  })

  test('0.1.0 step 1 has the memory double only: no real store is wired yet', () => {
    expect(REACHES.test(readFileSync(join(ROOT, 'server/secrets.ts'), 'utf8'))).toBe(false)
  })
})

describe('the memory double', () => {
  test('keeps, gives back and forgets a password by account id', async () => {
    const store = memoryStore()
    expect(await store.put('a1b2c3d4e5', new Secret('pw'))).toEqual({ ok: true })
    const taken = await store.take('a1b2c3d4e5')
    expect(taken.ok && taken.secret.reveal()).toBe('pw')
    await store.remove('a1b2c3d4e5')
    expect(await store.take('a1b2c3d4e5')).toEqual({ ok: false, kind: 'missing', why: SAYS.missing })
  })

  test('refuses an id that is not an account id (an address, a path)', async () => {
    const store = memoryStore()
    expect((await store.put('me@example.test', new Secret('pw'))).ok).toBe(false)
    expect((await store.put('../x', new Secret('pw'))).ok).toBe(false)
  })

  test('an empty password is refused in words', () => {
    expect(() => new Secret('')).toThrow('A password cannot be empty.')
  })
})
