// @vitest-environment node
import { expect, it } from 'vitest'
import { RELEASE, compareVersions, readRelease } from './release'

/*
 * The release as it is published: scripts/release-assets.mts writes the
 * version and the first six notes into latest.json, and every installed copy
 * reads them from there for its update notice.
 */

it('names a version every installed copy can read and compare', () => {
  expect(RELEASE.version).toMatch(/^20\d\d\.\d{1,2}\.\d{1,2}(?:\.\d{1,3})?$/)
  expect(readRelease({ version: RELEASE.version })?.version).toBe(
    RELEASE.version,
  )
  expect(compareVersions(RELEASE.version, '2026.12.23')).toBeGreaterThan(0)
})

it('says what is new in notes that arrive whole', () => {
  expect(RELEASE.notes.length).toBeGreaterThan(0)
  // This release's notes only: the list ships inside the package.
  expect(RELEASE.notes.length).toBeLessThanOrEqual(12)
  expect(new Set(RELEASE.notes).size).toBe(RELEASE.notes.length)
  for (const note of RELEASE.notes) {
    // A longer note is cut in the middle by readRelease.
    expect(note.length, note).toBeLessThanOrEqual(200)
    expect(note.length, note).toBeGreaterThan(20)
    expect(note, note).not.toMatch(/\n/)
  }
  const published = readRelease({
    version: RELEASE.version,
    notes: RELEASE.notes.slice(0, 6),
  })
  expect(published?.notes).toEqual(RELEASE.notes.slice(0, 6))
})

it('keeps to Steerloom’s own words', () => {
  const text = RELEASE.notes.join('\n')
  // Wording the product does not use, and a claim it does not make.
  expect(text).not.toMatch(/stand-?up/i)
  expect(text).not.toMatch(/reads? (?:the|your) code/i)
  expect(text).not.toMatch(/sign-in cookie/i)
  // Settings and switches that no longer exist.
  expect(text).not.toMatch(/STEERLOOM_SELF_UPDATE|Update now/)
})
