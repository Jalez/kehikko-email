import { expect } from 'bun:test'
import { defineSteps } from 'kehikot-module-protocol/testing/gherkin'

import { createElement } from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { Screen } from '../src/app.tsx'

export class World {
  open(project: string | null) {
    render(createElement(Screen, {
      host: { where: 'hosted', project, projectPath: project ? '/work/thesis' : null, epic: null, theme: 'light' },
    }))
  }
  async end() {
    cleanup()
  }
}

export const steps = defineSteps<World>(define => {
  define('I open Email without a project', w => w.open(null))
  define('I open Email in a project', w => w.open('Thesis'))
  define('I see that no mail accounts are set up', () => {
    expect(screen.getByText(/No mail accounts yet\./)).toBeTruthy()
  })
  define('the notice says my Mac will ask before reading a password', () => {
    expect(screen.getByTestId('empty').textContent).toMatch(/your Mac will ask you.*password/i)
  })
})
