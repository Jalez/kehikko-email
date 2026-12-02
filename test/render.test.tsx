import { afterEach, describe, expect, test } from 'bun:test'
import { cleanup, render, screen } from '@testing-library/react'

import { Screen } from '../src/app.tsx'
import type { Host } from '../src/wire/use-kehikot.ts'

afterEach(cleanup)

function host(over: Partial<Host> = {}): Host {
  return { where: 'hosted', project: null, projectPath: null, epic: null, theme: 'light', ...over }
}

describe('the screen', () => {
  test('framed with no project open, it still draws: accounts belong to this computer', () => {
    render(<Screen host={host()} />)
    expect(screen.getByTestId('empty').textContent).toContain('No mail accounts yet.')
  })

  test('says in plain words that the Mac will ask before a password is read', () => {
    render(<Screen host={host({ project: 'Thesis', projectPath: '/work/thesis' })} />)
    expect(screen.getByTestId('empty').textContent).toContain('your Mac will ask you')
  })

  test('alone, outside a host, it draws its own title', () => {
    render(<Screen host={host({ where: 'unhosted' })} />)
    expect(screen.getByText('Email')).toBeTruthy()
  })
})
