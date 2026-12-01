import { expect, it } from 'vitest'
import {
  END,
  SCENE_TICKS,
  stepAt,
  stepFirstTick,
  stepLastTick,
  terminalFrame,
} from './install-guide'

const text = (current: number, phase: number, still = false) =>
  terminalFrame(current, phase, still).map((line) => line.text)

it('types the command a letter per tick and shows its answer last', () => {
  expect(text(0, 0)).toEqual([''])
  expect(text(0, 10)).toEqual(['node'])
  // Typed in full and Return pressed, but not answered yet.
  expect(text(0, 24)).toEqual(['node --version'])
  expect(text(0, SCENE_TICKS - 1)).toEqual(['node --version', 'v22.12.0', ''])
})

it('keeps earlier commands on screen and never shows later ones', () => {
  expect(text(1, 0)).toEqual(['node --version', 'v22.12.0', ''])
  const last = text(2, SCENE_TICKS - 1)
  expect(last).toContain('added 1 package in 2s')
  expect(last.slice(-4)).toEqual([
    'steerloom',
    'Steerloom is starting at http://127.0.0.1:5173/',
    'Stop it with: steerloom stop',
    '',
  ])
  expect(text(1, SCENE_TICKS - 1)).not.toContain('steerloom')
})

it('shows the finished scene at once when motion is reduced', () => {
  expect(text(1, 0, true)).toEqual(text(1, SCENE_TICKS - 1))
})

it('maps the scenes to four steps, the browser being part of the last', () => {
  expect([0, 60, 120, 180, 240, END].map(stepAt)).toEqual([0, 1, 2, 3, 3, 3])
  expect([0, 1, 2, 3].map(stepFirstTick)).toEqual([0, 60, 120, 180])
  expect([0, 1, 2, 3].map(stepLastTick)).toEqual([59, 119, 179, END])
})
