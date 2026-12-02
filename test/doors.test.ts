import { describe, expect, test } from 'bun:test'

import { answer, ours } from '../doors.ts'
import { ID } from '../manifest.ts'

const none = new URLSearchParams()

describe('the doors', () => {
  test('the health check says which module this is', async () => {
    const reply = await answer('GET', '/healthz', none, null, null)
    expect((reply?.body as { id: string }).id).toBe(ID)
  })

  test('a path that is not ours is left to the page server, and an unknown /api path is refused', async () => {
    expect(ours('/src/main.tsx')).toBe(false)
    expect(await answer('GET', '/src/main.tsx', none, null, null)).toBeNull()
    expect(ours('/api/nothing')).toBe(true)
    expect((await answer('GET', '/api/nothing', none, null, null))?.status).toBe(404)
  })

  test('there is no MCP door yet: nothing here is for agents in this step', async () => {
    expect(ours('/mcp')).toBe(false)
    expect(await answer('POST', '/mcp', none, { jsonrpc: '2.0', id: 1, method: 'tools/list' }, null)).toBeNull()
  })
})
