import { afterAll, describe, expect, test } from 'bun:test'
import { createServer } from 'node:net'

import { words } from './standins/imap.ts'
import { HOST, listenFree, ownAddress, reserved } from './standins/ports.ts'

/* The stand-ins' own fences: where they listen, and what a test may connect to. */

const mine = createServer()
const port = await listenFree(mine)
afterAll(() => new Promise<void>((done) => mine.close(() => done())))

describe('where a stand-in listens', () => {
  test('on loopback, on a port the OS gave, never 20000–21999', () => {
    const address = mine.address()
    expect(address && typeof address === 'object' && address.address).toBe(HOST)
    expect(port).toBeGreaterThan(0)
    expect(reserved(port)).toBe(false)
    expect([reserved(19999), reserved(20000), reserved(21999), reserved(22000)]).toEqual([false, true, true, false])
  })
})

describe('what a test may connect to', () => {
  test('a port this process listens on, on loopback', () => {
    expect(() => ownAddress([mine], HOST, port)).not.toThrow()
  })

  test('not another host, not a reserved port, not a port of somebody else', () => {
    expect(() => ownAddress([mine], 'localhost', port)).toThrow('loopback only')
    expect(() => ownAddress([mine], '10.0.0.1', port)).toThrow('loopback only')
    expect(() => ownAddress([mine], HOST, 20500)).toThrow('20000–21999')
    expect(() => ownAddress([mine], HOST, port === 65000 ? 65001 : 65000)).toThrow('no server of this process')
  })
})

describe('the IMAP stand-in reads a command line', () => {
  test('atoms and quoted strings, with escapes', () => {
    expect(words('a1 LOGIN "me@example.test" "p\\"w\\\\x"')).toEqual(['a1', 'LOGIN', 'me@example.test', 'p"w\\x'])
    expect(words('a2 LIST "" ""')).toEqual(['a2', 'LIST', '', ''])
  })
})
