import {
  COMMAND_WINDOW,
  type CommandPlatform,
} from '../../../lib/workspace/command-window'
import type { Commands } from '../../../lib/workspace/install-commands'

/*
 * The install walkthrough: what the command window shows at each step.
 * Nothing here runs; the page plays it as an illustration.
 */
export type GuidePlatform = CommandPlatform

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
  /** Ticks between pressing Enter and the answer. */
  wait: number
  /** npm's spinner turns while it works. */
  spinner?: boolean
}

/** The three commands, in order, with what each one answers. */
export const terminalBlocks = ({
  install,
  start,
  brief,
  stop,
}: Commands): TerminalBlock[] => [
  { command: NODE_CHECK_COMMAND, output: ['v22.19.0'], wait: 4 },
  {
    command: install,
    output: ['', 'added 1 package in 2s'],
    wait: 14,
    spinner: true,
  },
  {
    command: start,
    output: [
      `Steerloom is starting at ${LOCAL_ADDRESS}`,
      `Print a briefing with: ${brief}`,
      `Stop it with: ${stop}`,
    ],
    wait: 6,
  },
]

export interface TerminalLine {
  /** A line at the prompt; otherwise an answer. */
  typed: boolean
  text: string
  /** Just pasted: it lights up for a moment. */
  pasted?: boolean
}

/*
 * Each command, as the guide asks for it: copied from the step on the left
 * (its Copy button lights up), pasted whole, Enter pressed, then the answer.
 */
const COPY_FROM = 3
const PASTE_AT = 13
const PASTED_FOR = 6
const ENTER_AT = 20
const SPINNER = '⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏'

/** The step whose Copy button lights up, `phase` ticks into `scene`. */
export function copyingStep(scene: number, phase: number): number | null {
  const command = scene >= 1 && scene <= 3
  return command && phase >= COPY_FROM && phase < PASTE_AT + 2 ? scene : null
}

/** The Enter key shows as pressed around the moment it is. */
export const enterPressed = (phase: number) =>
  phase >= ENTER_AT - 2 && phase <= ENTER_AT + 1

/**
 * The command window while command `current` is being run, `phase` ticks
 * into its scene: earlier commands stay on screen, this one is pasted whole,
 * and its answer comes after Enter. `still` shows the finished scene at once,
 * for people who asked for less motion.
 */
export function terminalFrame(
  blocks: TerminalBlock[],
  current: number,
  phase: number,
  still = false,
): TerminalLine[] {
  const lines: TerminalLine[] = []
  for (const block of blocks.slice(0, current)) {
    lines.push({ typed: true, text: block.command })
    for (const text of block.output) lines.push({ typed: false, text })
  }
  const block = blocks[current]
  if (!block) return lines
  const pasted = still || phase >= PASTE_AT
  const answered = still || phase >= ENTER_AT + block.wait
  lines.push({
    typed: true,
    text: pasted ? block.command : '',
    ...(!still && pasted && phase < PASTE_AT + PASTED_FOR
      ? { pasted: true }
      : {}),
  })
  if (answered) {
    for (const text of block.output) lines.push({ typed: false, text })
    lines.push({ typed: true, text: '' })
  } else if (block.spinner && phase >= ENTER_AT)
    lines.push({ typed: false, text: SPINNER[phase % SPINNER.length]! })
  return lines
}

/*
 * The browser at the end: Steerloom opens ready to use, the demo is chosen,
 * and its three teams come up, the first with its number.
 */
const POINT_AT = 14
const PRESS_AT = 22
const TEAMS_AT = 26

export type BrowserStage = 'choose' | 'pointing' | 'pressed' | 'teams'

export function browserStage(phase: number, still = false): BrowserStage {
  if (still || phase >= TEAMS_AT) return 'teams'
  if (phase >= PRESS_AT) return 'pressed'
  if (phase >= POINT_AT) return 'pointing'
  return 'choose'
}

/** The first team's number counts up as it appears. */
export function headlineCount(
  phase: number,
  target: number,
  still = false,
): number {
  if (still) return target
  return Math.max(0, Math.min(target, Math.floor((phase - TEAMS_AT) / 3)))
}

/** What a scene shows, in words: the image's name for screen readers. */
export function sceneLabel(
  blocks: TerminalBlock[],
  scene: number,
  platform: GuidePlatform,
): string {
  const { name: shell } = COMMAND_WINDOW[platform]
  if (scene === 0) return `Demonstration: searching the computer for ${shell}.`
  const block = blocks[scene - 1]
  if (block)
    return `Demonstration: in ${shell}, the command ${block.command} answers ${block.output
      .filter(Boolean)
      .join('. ')}`
  return 'Demonstration: the browser opens Steerloom, ready to use, and the demo shows three made-up teams, the one that needs you first at the front.'
}
