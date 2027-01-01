import { expect, it } from 'vitest'
import {
  commandsFor,
  OWN_FOLDER,
  SHORT,
  WINDOWS,
} from '../../../lib/workspace/install-commands'
import {
  browserStage,
  copyingStep,
  END,
  enterPressed,
  headlineCount,
  SCENE_TICKS,
  stepAt,
  stepFirstTick,
  stepLastTick,
  terminalBlocks,
  terminalFrame,
} from './install-guide'

const blocks = terminalBlocks(commandsFor(SHORT))
const text = (current: number, phase: number, still = false) =>
  terminalFrame(blocks, current, phase, still).map((line) => line.text)

it('pastes the command whole, as the guide asks, and answers after Enter', () => {
  expect(text(0, 0)).toEqual([''])
  // Copied from the step on the left first: its button lights up.
  expect(copyingStep(1, 8)).toBe(1)
  expect(copyingStep(1, 30)).toBeNull()
  expect(copyingStep(0, 8)).toBeNull()
  // Pasted whole and lit up for a moment, never typed a letter at a time.
  expect(text(0, 12)).toEqual([''])
  expect(text(0, 13)).toEqual(['node --version'])
  expect(terminalFrame(blocks, 0, 13)[0]!.pasted).toBe(true)
  expect(terminalFrame(blocks, 0, 19)[0]!.pasted).toBeUndefined()
  // Enter pressed, then the answer.
  expect(enterPressed(20)).toBe(true)
  expect(enterPressed(12)).toBe(false)
  expect(text(0, SCENE_TICKS - 1)).toEqual(['node --version', 'v22.19.0', ''])
})

it('turns npm’s spinner while it installs', () => {
  const working = text(1, 25)
  expect(working.at(-1)).toMatch(/^[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏]$/)
  expect(text(1, SCENE_TICKS - 1)).toContain('added 1 package in 2s')
})

it('ends on the made-up teams, the first one’s number counting up', () => {
  expect(browserStage(0)).toBe('choose')
  expect(browserStage(16)).toBe('pointing')
  expect(browserStage(23)).toBe('pressed')
  expect(browserStage(40)).toBe('teams')
  expect(browserStage(0, true)).toBe('teams')
  expect(headlineCount(26, 4)).toBe(0)
  expect(headlineCount(32, 4)).toBe(2)
  expect(headlineCount(59, 4)).toBe(4)
  expect(headlineCount(0, 4, true)).toBe(4)
})

it('keeps earlier commands on screen and never shows later ones', () => {
  expect(text(1, 0)).toEqual(['node --version', 'v22.19.0', ''])
  const last = text(2, SCENE_TICKS - 1)
  expect(last).toContain('added 1 package in 2s')
  expect(last.slice(-5)).toEqual([
    'steerloom',
    'Steerloom is starting at http://127.0.0.1:5173/',
    'Print a briefing with: steerloom brief',
    'Stop it with: steerloom stop',
    '',
  ])
  expect(text(1, SCENE_TICKS - 1)).not.toContain('steerloom')
})

it('prints every later command in the form the first one was typed in', () => {
  for (const form of [OWN_FOLDER, WINDOWS]) {
    const { install, start, brief, stop } = commandsFor(form)
    const shown = terminalFrame(terminalBlocks(commandsFor(form)), 2, 0, true)
    expect(shown.filter(({ typed }) => typed).map((line) => line.text)).toEqual(
      ['node --version', install, start, ''],
    )
    expect(shown.map((line) => line.text)).toContain(
      `Print a briefing with: ${brief}`,
    )
    expect(shown.map((line) => line.text)).toContain(`Stop it with: ${stop}`)
  }
})

it('shows the finished scene at once when motion is reduced', () => {
  expect(text(1, 0, true)).toEqual(text(1, SCENE_TICKS - 1))
})

it('maps the scenes to four steps, the browser being part of the last', () => {
  expect([0, 60, 120, 180, 240, END].map(stepAt)).toEqual([0, 1, 2, 3, 3, 3])
  expect([0, 1, 2, 3].map(stepFirstTick)).toEqual([0, 60, 120, 180])
  expect([0, 1, 2, 3].map(stepLastTick)).toEqual([59, 119, 179, END])
})
