// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

/*
 * The build writes -webkit-backdrop-filter itself. A hand-written one after
 * the standard line makes the build drop the standard one: the glass surfaces
 * then lose their blur in Chrome, Edge and Firefox, in the built app only.
 */
it('leaves the -webkit- form of backdrop-filter to the build', () => {
  const files = readdirSync(import.meta.dirname, { recursive: true })
    .map(String)
    .filter((file) => file.endsWith('.css'))
  expect(files.length).toBeGreaterThan(5)
  const written = files.filter((file) =>
    // A declaration, not the question in @supports.
    /[;{]\s*-webkit-backdrop-filter\s*:/.test(
      readFileSync(join(import.meta.dirname, file), 'utf8'),
    ),
  )
  expect(written).toEqual([])
})
