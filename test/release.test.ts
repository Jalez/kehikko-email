import { describe, expect, test } from 'bun:test'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import pkg from '../package.json'

/*
 * Email is not released on a merge. Only the owner's tag or "Run workflow"
 * starts a release, and "Run workflow" tags only when notes/<version>.md
 * exists, which it does not until the person decides Email is ready.
 */

const ROOT = join(import.meta.dirname, '..')
const RELEASE = readFileSync(join(ROOT, '.github/workflows/release.yml'), 'utf8')
/** The workflow without its comments, so prose that says "push to main" is not read as a trigger. */
const CODE = RELEASE.split('\n').filter((line) => !line.trimStart().startsWith('#')).join('\n')
const ON = /^on:\n((?:[ \t]+.*\n|\n)*?)(?=^\S)/m.exec(CODE)?.[1] ?? ''

describe('the release workflow', () => {
  test('starts only on a v* tag or Run workflow', () => {
    expect(ON).toMatch(/^ {2}push:\n {4}tags: \["v\*"\]\n/m)
    expect(ON).toMatch(/^ {2}workflow_dispatch:/m)
    expect(ON.match(/^ {2}\S+:/gm)).toEqual(['  push:', '  workflow_dispatch:'])
  })

  test('has no push-to-main (or any branch) trigger', () => {
    expect(ON).not.toMatch(/branches/)
    expect(CODE).not.toMatch(/branches\s*:\s*\[?\s*main/)
  })

  test('runs the shared release with the app\'s Bun', () => {
    expect(CODE).toContain('uses: Jalez/kehikko-desktop/.github/workflows/module-release.yml@main')
    expect(CODE).toMatch(/bun-version: 1\.4\.4/)
  })
})

describe('the release notes', () => {
  test('none exist for this version, so Run workflow would tag nothing', () => {
    expect(existsSync(join(ROOT, 'notes', `${pkg.version}.md`))).toBe(false)
    expect(readdirSync(join(ROOT, 'notes')).filter((name) => /^\d+\.\d+\.\d+\.md$/.test(name))).toEqual([])
  })
})
