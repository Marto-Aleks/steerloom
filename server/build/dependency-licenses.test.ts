// @vitest-environment node
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, it } from 'vitest'
import { licenseParts } from './third-party-licenses'

/*
 * Every package the project installs, tools included, has a licence somebody
 * has read. A new dependency with another licence fails here until its terms
 * are read and it is added on purpose. What ships with the app has a shorter
 * list of its own (third-party-licenses.ts); this one is for the tools that
 * build and test it, which are used and never handed on.
 */
const REVIEWED_FOR_TOOLS = [
  '0BSD',
  'Apache-2.0',
  'BlueOak-1.0.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'CC-BY-4.0',
  'CC0-1.0',
  'ISC',
  'MIT',
  'MIT-0',
  // Used as it comes, never changed: its terms apply to changes of its files.
  'MPL-2.0',
  'Python-2.0',
  'Unlicense',
  // The bundled fonts, which ship with their licence texts (font-licenses.ts).
  'OFL-1.1',
]

/**
 * Packages under a licence of their own, each named with where its terms are
 * and why it is here. The film tooling: free for individuals and small
 * companies, a paid company licence for larger ones (README).
 */
const OWN_TERMS = /^(?:remotion|@remotion\/[\w-]+)$/

it('installs no package under a licence nobody has reviewed', () => {
  const root = resolve(import.meta.dirname, '..', '..')
  const lock = JSON.parse(
    readFileSync(join(root, 'package-lock.json'), 'utf8'),
  ) as { packages: Record<string, { license?: string }> }
  const unreviewed: string[] = []
  let checked = 0
  for (const [path, entry] of Object.entries(lock.packages)) {
    if (!path) continue
    checked += 1
    const name = path.replace(/^.*node_modules\//, '')
    if (OWN_TERMS.test(name)) continue
    const parts = licenseParts(entry.license ?? '')
    if (
      parts.length === 0 ||
      !parts.every((part) => REVIEWED_FOR_TOOLS.includes(part))
    )
      unreviewed.push(`${name}: ${entry.license ?? 'none stated'}`)
  }
  expect(checked).toBeGreaterThan(100)
  expect(unreviewed).toEqual([])
})
