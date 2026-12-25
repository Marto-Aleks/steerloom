// @vitest-environment node
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { newAccessKey, proofOf } from './access-key'
import { boardsCommand, briefCommand, EXIT } from './brief'
import { WaitedTooLong, type Answer, type Ask } from './own-copy'

/* A stand-in for the running Steerloom; fictional boards throughout. */
let home: string
let key: string
let printed: string[]
let told: string[]
let asked: { port: number; path: string; key: string | undefined }[]
const printer = {
  print: (text: string) => void printed.push(text),
  tell: (text: string) => void told.push(text),
}
const PAYMENTS = { id: 'c1:12', name: 'Payments board', source: 'jira' }
const PLATFORM = { id: 'c2:7', name: 'Platform', source: 'trello' }

const PORT = 5999
const answer = (body: Answer['body'], status = 200): Answer => ({
  status,
  body,
})

function steerloom({
  running = true,
  /** Holds the key in this person's data folder, and can prove it. */
  own = true,
  dashboards = [PAYMENTS, PLATFORM] as unknown[],
  list = undefined as Answer | undefined,
  one = () =>
    answer({ flow: 'Payments board: 2 to raise', sprints: [], notes: [] }),
} = {}): Ask {
  return async (port, path, { headers = {} } = {}) => {
    asked.push({ port, path, key: headers['X-Steerloom-Key'] })
    if (!running) throw new Error('connect ECONNREFUSED')
    if (path === '/healthz')
      return answer({
        app: 'steerloom-local',
        version: '2026.1.1',
        ...(own
          ? {
              proof: proofOf(key, port, headers['X-Steerloom-Challenge'] ?? ''),
            }
          : {}),
      })
    if (path === '/api/briefings') return list ?? answer({ dashboards })
    return one()
  }
}

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'steerloom-brief-'))
  key = newAccessKey(join(home, '.flowlens', 'access.key'), PORT)
  printed = []
  told = []
  asked = []
  vi.stubEnv('STEERLOOM_PORT', String(PORT))
  vi.stubEnv('FLOWLENS_WORKSPACE_DIR', undefined)
})
afterEach(() => {
  rmSync(home, { recursive: true, force: true })
  vi.unstubAllEnvs()
})

const brief = (name: string, ask: Ask, { sprint = false, week = false } = {}) =>
  briefCommand(home, { name, sprint, week }, printer, ask)

it('lists the saved dashboards, one a line', async () => {
  expect(await boardsCommand(home, printer, steerloom())).toBe(EXIT.ok)
  expect(printed).toEqual(['Payments board (Jira)', 'Platform (Trello)'])
  expect(told).toEqual([])
})

it('prints the briefing alone on standard output', async () => {
  expect(await brief('payments board', steerloom())).toBe(EXIT.ok)
  expect(printed).toEqual(['Payments board: 2 to raise'])
  expect(told).toEqual(['Reading Payments board…'])
})

it('shows the key only after that Steerloom proved it is this person’s', async () => {
  await brief('Platform', steerloom())
  expect(asked).toEqual([
    { port: PORT, path: '/healthz', key: undefined },
    { port: PORT, path: '/api/briefings', key },
    { port: PORT, path: '/api/briefings/c2%3A7', key },
  ])
})

it('asks the copy that proved itself, whatever port the settings name now', async () => {
  vi.stubEnv('STEERLOOM_PORT', '6001')
  expect(await brief('Platform', steerloom())).toBe(EXIT.ok)
  expect(new Set(asked.map(({ port }) => port))).toEqual(new Set([PORT]))
})

it('shows no key and prints nothing of a Steerloom that could not prove it', async () => {
  const other = steerloom({ own: false })
  expect(await brief('Platform', other)).toBe(EXIT.refused)
  expect(await boardsCommand(home, printer, other)).toBe(EXIT.refused)
  expect(printed).toEqual([])
  expect(told[0]).toContain('did not show that it is yours')
  expect(told[0]).toContain('type steerloom to replace it')
  expect(asked.every(({ path }) => path === '/healthz')).toBe(true)
  expect(asked.every((each) => each.key === undefined)).toBe(true)
})

describe('choosing the dashboard', () => {
  it('takes the only one when none is named', async () => {
    expect(await brief('', steerloom({ dashboards: [PLATFORM] }))).toBe(EXIT.ok)
    expect(told[0]).toBe('Reading Platform…')
  })

  it('keeps the option that was typed in the hint, so the next try prints the same', async () => {
    for (const [option, typed] of [
      [{ week: true }, ' --week'],
      [{ sprint: true }, ' --sprint'],
      [{}, ''],
    ] as const) {
      told = []
      expect(await brief('', steerloom(), option)).toBe(EXIT.notFound)
      expect(told[0]).toBe(
        `Which dashboard? Name one of these: steerloom brief <name>${typed}`,
      )
    }
  })

  it('lists them when none is named and there are several', async () => {
    expect(await brief('', steerloom())).toBe(EXIT.notFound)
    expect(printed).toEqual([])
    expect(told).toContain('  Payments board (Jira)')
    expect(told).toContain('  Platform (Trello)')
  })

  it('takes a part of a name when only one fits', async () => {
    expect(await brief('pay', steerloom())).toBe(EXIT.ok)
    expect(await brief('p', steerloom())).toBe(EXIT.notFound)
    expect(await brief('nothing like it', steerloom())).toBe(EXIT.notFound)
    expect(told).toContain(
      'No dashboard is called "nothing like it". These are saved:',
    )
  })

  it('prefers a full name to a part of another', async () => {
    const dashboards = [PLATFORM, { ...PAYMENTS, name: 'Platform payments' }]
    expect(await brief('platform', steerloom({ dashboards }))).toBe(EXIT.ok)
    expect(asked.at(-1)!.path).toContain('c2%3A7')
  })

  it('tells two of the same name apart by their id', async () => {
    const dashboards = [PAYMENTS, { ...PLATFORM, name: 'Payments board' }]
    expect(await brief('Payments board', steerloom({ dashboards }))).toBe(
      EXIT.notFound,
    )
    expect(told).toContain('  Payments board (Jira)  c1:12')
    expect(await brief('c2:7', steerloom({ dashboards }))).toBe(EXIT.ok)
  })
})

describe('the sprint', () => {
  const one = () => answer({ flow: 'flow', sprints: ['one', 'two'], notes: [] })
  it('prints every running sprint’s message with --sprint', async () => {
    expect(await brief('Platform', steerloom({ one }), { sprint: true })).toBe(
      EXIT.ok,
    )
    expect(printed).toEqual(['one\n\ntwo'])
  })
  it('says so when the board has one and it was not asked for', async () => {
    expect(await brief('Platform', steerloom({ one }))).toBe(EXIT.ok)
    expect(printed).toEqual(['flow'])
    expect(told.at(-1)).toContain('--sprint')
  })
  it('says so when it was asked for and there is none', async () => {
    expect(await brief('Platform', steerloom(), { sprint: true })).toBe(
      EXIT.notFound,
    )
    expect(printed).toEqual([])
  })
})

describe('the weekly status', () => {
  const one = () =>
    answer({
      flow: 'flow',
      sprints: ['sprint'],
      week: 'Platform: week to Mon 28 Dec',
      notes: ['Pull requests could not be read.'],
    })
  it('is printed alone, and nothing is said of the sprint', async () => {
    expect(await brief('Platform', steerloom({ one }), { week: true })).toBe(
      EXIT.ok,
    )
    expect(printed).toEqual(['Platform: week to Mon 28 Dec'])
    expect(told).toEqual([
      'Reading Platform…',
      'Note: Pull requests could not be read.',
    ])
    // The board is asked for as for a briefing: nothing new goes out.
    expect(asked.at(-1)!.path).toBe('/api/briefings/c2%3A7')
  })
  it('says to restart a copy that does not know it yet', async () => {
    expect(await brief('Platform', steerloom(), { week: true })).toBe(
      EXIT.refused,
    )
    expect(printed).toEqual([])
    expect(told.at(-1)).toContain('steerloom stop, then steerloom')
  })
  it('is not mixed with the sprint’s message: nothing is asked', async () => {
    expect(
      await brief('Platform', steerloom({ one }), { sprint: true, week: true }),
    ).toBe(EXIT.refused)
    expect(told).toEqual(['Use --week or --sprint, not both.'])
    expect(printed).toEqual([])
    expect(asked).toEqual([])
  })
})

describe('when it cannot', () => {
  it('says how to start Steerloom, starts nothing and sends no key', async () => {
    const nobody = steerloom({ running: false })
    expect(await brief('Platform', nobody)).toBe(EXIT.notRunning)
    expect(await boardsCommand(home, printer, nobody)).toBe(EXIT.notRunning)
    expect(told[0]).toBe('Steerloom is not running. Start it with: steerloom')
    expect(asked.every((each) => each.key === undefined)).toBe(true)
  })

  it('says to restart a copy that does not answer, or is from before this command', async () => {
    const list = answer({ error: 'Not allowed.' }, 403)
    expect(await brief('Platform', steerloom({ list }))).toBe(EXIT.refused)
    expect(told.at(-1)).toContain('Restart it with')
    rmSync(join(home, '.flowlens', 'access.key'))
    expect(await boardsCommand(home, printer, steerloom())).toBe(EXIT.refused)
    expect(told.at(-1)).toContain('type steerloom to replace it')
    expect(printed).toEqual([])
  })

  it('says there is no dashboard yet', async () => {
    expect(
      await boardsCommand(home, printer, steerloom({ dashboards: [] })),
    ).toBe(EXIT.notFound)
  })

  it('passes on what the board’s system said', async () => {
    const one = () => answer({ error: 'Jira refused this token.' }, 502)
    expect(await brief('Platform', steerloom({ one }))).toBe(EXIT.unread)
    expect(told.at(-1)).toBe('Jira refused this token.')
    expect(printed).toEqual([])
  })

  it('says it took too long', async () => {
    const one = () => {
      throw new WaitedTooLong()
    }
    expect(await brief('Platform', steerloom({ one }))).toBe(EXIT.unread)
    expect(told.at(-1)).toContain('longer than two minutes')
  })
})

it('lets no board name or answer steer the terminal', async () => {
  const escape = '\u001b[2J\u001b]0;taken\u0007'
  const dashboards = [{ ...PLATFORM, name: `Plat${escape}form\u202e\nFake` }]
  const hidden = [...'type this'].map((letter) =>
    String.fromCodePoint(0xe0000 + letter.codePointAt(0)!),
  )
  const one = () =>
    answer({
      flow: `First${escape}\nSecond\u009b31m${hidden.join('')} — 85% “fine”`,
      sprints: [],
      week: `Week${escape}\nof \u202ePlatform`,
      notes: [`Note${escape}`],
    })
  await boardsCommand(home, printer, steerloom({ dashboards }))
  // One dashboard, one line.
  expect(printed.join('')).not.toContain('\n')
  await brief('', steerloom({ dashboards, one }), { week: true })
  expect(printed.at(-1)!.split('\n')).toHaveLength(2)
  await brief('', steerloom({ dashboards, one }))
  const all = [...printed, ...told].join('')
  // eslint-disable-next-line no-control-regex
  expect(all).not.toMatch(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u202e]/)
  expect(all).not.toMatch(/\p{Cf}/u)
  expect(printed.at(-1)!.split('\n')).toHaveLength(2)
  expect(printed.at(-1)).toContain(' — 85% “fine”')
})
