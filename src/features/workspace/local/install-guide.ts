import {
  INSTALL_COMMAND,
  START_COMMAND,
} from '../../../lib/workspace/install-commands'

/*
 * The install walkthrough: what the command window shows at each step.
 * Nothing here runs; the page plays it as an illustration.
 */
export type GuidePlatform = 'unix' | 'windows'

export const NODE_CHECK_COMMAND = 'node --version'
export const LOCAL_ADDRESS = 'http://127.0.0.1:5173/'

/** One tick is 100 ms; every scene lasts this many. */
export const SCENE_TICKS = 60
/**
 * The step each scene belongs to. Five scenes: finding the command window,
 * the three commands in it, and the browser, which belongs to the last step.
 */
export const SCENE_STEP = [0, 1, 2, 3, 3] as const
export const SCENE_COUNT = SCENE_STEP.length
export const STEP_COUNT = 4
export const END = SCENE_TICKS * SCENE_COUNT - 1

export const sceneAt = (tick: number) =>
  Math.min(SCENE_COUNT - 1, Math.floor(tick / SCENE_TICKS))
export const stepAt = (tick: number) => SCENE_STEP[sceneAt(tick)] ?? 0
export const stepFirstTick = (step: number) =>
  Math.max(
    0,
    SCENE_STEP.findIndex((value) => value === step),
  ) * SCENE_TICKS
export const stepLastTick = (step: number) =>
  (SCENE_STEP.lastIndexOf(step as (typeof SCENE_STEP)[number]) + 1) *
    SCENE_TICKS -
  1

export interface TerminalBlock {
  command: string
  output: string[]
  /** Ticks between pressing Return and the answer. */
  wait: number
}

/** The three commands, in order, with what each one answers. */
export const TERMINAL: TerminalBlock[] = [
  { command: NODE_CHECK_COMMAND, output: ['v22.12.0'], wait: 4 },
  { command: INSTALL_COMMAND, output: ['', 'added 1 package in 2s'], wait: 14 },
  {
    command: START_COMMAND,
    output: [
      `Steerloom is starting at ${LOCAL_ADDRESS}`,
      'Stop it with: steerloom stop',
    ],
    wait: 6,
  },
]

export interface TerminalLine {
  /** A line the person types, after the prompt; otherwise an answer. */
  typed: boolean
  text: string
}

const TYPING_STARTS = 6
const RETURN_PAUSE = 3

/**
 * The command window while command `current` is being run, `phase` ticks
 * into its scene: earlier commands stay on screen, this one is typed a
 * letter per tick, and its answer comes last. `still` shows the finished
 * scene at once, for people who asked for less motion.
 */
export function terminalFrame(
  current: number,
  phase: number,
  still = false,
): TerminalLine[] {
  const lines: TerminalLine[] = []
  for (const block of TERMINAL.slice(0, current)) {
    lines.push({ typed: true, text: block.command })
    for (const text of block.output) lines.push({ typed: false, text })
  }
  const block = TERMINAL[current]
  if (!block) return lines
  const answered =
    still ||
    phase >= TYPING_STARTS + block.command.length + RETURN_PAUSE + block.wait
  lines.push({
    typed: true,
    text: still
      ? block.command
      : block.command.slice(0, Math.max(0, phase - TYPING_STARTS)),
  })
  if (answered) {
    for (const text of block.output) lines.push({ typed: false, text })
    lines.push({ typed: true, text: '' })
  }
  return lines
}

/** What a scene shows, in words: the image's name for screen readers. */
export function sceneLabel(scene: number, platform: GuidePlatform): string {
  const shell = platform === 'windows' ? 'PowerShell' : 'Terminal'
  if (scene === 0) return `Demonstration: searching the computer for ${shell}.`
  const block = TERMINAL[scene - 1]
  if (block)
    return `Demonstration: in ${shell}, the command ${block.command} answers ${block.output
      .filter(Boolean)
      .join('. ')}`
  return 'Demonstration: the browser opens Steerloom, signed in.'
}
