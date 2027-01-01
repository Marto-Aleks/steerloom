// @vitest-environment node
import { execFile } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, expect, it } from 'vitest'
import { EVAL_CASES } from './cases'

/*
 * The runner as it is typed in Terminal, against a service that this
 * computer plays (stand-in.ts): what it says before it asks, what each
 * question used, and that it stops by itself.
 */

/** Its own folder: no settings file with a real key is ever in it. */
let folder: string | undefined
afterEach(() => {
  if (folder) rmSync(folder, { recursive: true, force: true })
})

const loader = createRequire(import.meta.url).resolve('tsx')
const inThisFolder = (name: string) => join(import.meta.dirname, name)

async function run(...args: string[]) {
  folder = mkdtempSync(join(tmpdir(), 'steerloom-eval-'))
  return new Promise<{ code: number; says: string; asked: string[] }>(
    (resolve) => {
      execFile(
        process.execPath,
        [
          '--import',
          pathToFileURL(loader).href,
          '--import',
          pathToFileURL(inThisFolder('stand-in.ts')).href,
          inThisFolder('run.ts'),
          '--openai',
          'fictional-model',
          ...args,
        ],
        {
          cwd: folder,
          env: { ...process.env, OPENAI_API_KEY: 'fictional-key' },
        },
        (error, stdout, stderr) =>
          resolve({
            code: typeof error?.code === 'number' ? error.code : 0,
            says: stdout,
            asked: stderr
              .split('\n')
              .filter((line) => line.startsWith('asked ')),
          }),
      )
    },
  )
}

it('says how many questions it would ask, and asks none without a limit', async () => {
  const { code, says, asked } = await run()
  expect(says).toContain(
    `fictional-model at api.openai.com · ${EVAL_CASES.length} questions × 1`,
  )
  expect(says).toContain('Nothing was asked.')
  expect(asked).toEqual([])
  expect(code).toBe(0)
})

it('runs through at the newer address, with the tokens of each question and of all', async () => {
  const { says, asked } = await run(
    '--tokens',
    '100000',
    '--only',
    'rework-quiet,standup',
  )
  expect(says).toContain('· 2 questions × 1 ·')
  expect(says).toContain('Stops once it has used 100000 tokens.')
  for (const id of ['rework-quiet', 'standup'])
    expect(says).toMatch(
      new RegExp(` ${id} .* 3500 in \\(0 cached\\), 160 out`),
    )
  expect(says).toContain('6 model calls · 7000 in (0 cached), 320 out')
  expect(asked).toEqual([
    'asked /v1/chat/completions with tools',
    'asked /v1/responses with tools',
    'asked /v1/responses with tools',
    'asked /v1/chat/completions without tools',
    // The second question does not ask the older address again.
    'asked /v1/responses with tools',
    'asked /v1/responses with tools',
    'asked /v1/chat/completions without tools',
  ])
})

it('stops by itself at the limit, in the middle of a question too', async () => {
  // The first question takes 3,660 tokens, the second one's first call 1,050.
  const { code, says, asked } = await run(
    '--tokens',
    '4500',
    '--only',
    'rework-quiet,standup',
  )
  expect(says).toContain(
    'Stopped after 1 of 2 questions: 4710 tokens used, and 4500 is the limit.',
  )
  expect(asked).toHaveLength(5)
  expect(code).toBe(2)
})
