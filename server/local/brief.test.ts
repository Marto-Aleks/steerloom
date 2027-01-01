// @vitest-environment node
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computeReport } from '../../src/lib/briefing/report'
import { DEMO_FILTERS, demoSnapshot } from '../../src/lib/workspace/demo'
import {
  commandsFor,
  OWN_FOLDER,
  SHORT,
} from '../../src/lib/workspace/install-commands'
import { newAccessKey, proofOf } from './access-key'
import { boardsCommand, briefCommand, EXIT } from './brief'
import type { BriefRequest } from './cli'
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

const copy = () => ({ home, commands: commandsFor(SHORT) })
const brief = (name: string, ask: Ask, asked: Partial<BriefRequest> = {}) =>
  briefCommand(
    copy(),
    { name, sprint: false, week: false, ...asked },
    printer,
    ask,
  )

it('lists the saved dashboards, one a line', async () => {
  expect(await boardsCommand(copy(), printer, steerloom())).toBe(EXIT.ok)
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
  expect(await boardsCommand(copy(), printer, other)).toBe(EXIT.refused)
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
      [{ items: '40', by: '2027-03-31' }, ' --items 40 --by 2027-03-31'],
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

  it('gives the id of a name that a command window would act on', async () => {
    for (const name of ['R&D', 'Team "A"', '50% done', 'A>B', '$HOME', '-x']) {
      told.length = 0
      const dashboards = [{ ...PAYMENTS, name }, PLATFORM]
      expect(await brief('nothing like it', steerloom({ dashboards }))).toBe(
        EXIT.notFound,
      )
      expect(told).toContain(`  ${name} (Jira)  c1:12`)
      expect(told).toContain('  Platform (Trello)')
      expect(await brief('c1:12', steerloom({ dashboards }))).toBe(EXIT.ok)
    }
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

describe('the forecast', () => {
  // A made-up board, read on a day that stays the same: over the wire.
  const { forecast, loadedAt } = computeReport(
    demoSnapshot('demo-product', new Date('2026-12-31T09:00:00Z')),
    DEMO_FILTERS,
    { forecastCheck: false },
  )
  const body = {
    flow: 'flow',
    sprints: ['sprint'],
    week: 'week',
    notes: [],
    ...(JSON.parse(JSON.stringify({ forecast, readAt: loadedAt })) as object),
  }
  const one = () => answer(body)
  const said = (...lines: string[]) =>
    [
      'Platform: forecast as of 31 Dec',
      '',
      ...lines,
      '',
      'From Steerloom',
    ].join('\n')

  it('is what the card copies, for a number, a day or both', async () => {
    for (const [question, lines] of [
      [
        { items: '40', by: '2027-02-28' },
        [
          'The next 40 items: 85% likely by Thu 15 Apr.',
          'By 28 Feb: at least 22 items (85%), about 34 (50%).',
        ],
      ],
      // What is left out is what the card opens with: the items in progress,
      // and the end of the quarter.
      [
        { items: '40' },
        [
          'The next 40 items: 85% likely by Thu 15 Apr.',
          'By 31 Mar: at least 34 items (85%), about 52 (50%).',
        ],
      ],
      [
        { by: '2027-12-31' },
        [
          'The next 9 items: 85% likely by Tue 26 Jan.',
          'By 31 Dec 2027: at least 141 items (85%), about 214 (50%).',
        ],
      ],
    ] as const) {
      printed = []
      told = []
      expect(await brief('Platform', steerloom({ one }), question)).toBe(
        EXIT.ok,
      )
      expect(printed).toEqual([said(...lines)])
      expect(told).toEqual(['Reading Platform…'])
      // Neither is handed on: the board is asked for as for a briefing.
      expect(asked.at(-1)!.path).toBe('/api/briefings/c2%3A7')
    }
  })

  it('takes only a whole number and a day of the calendar, and asks nothing otherwise', async () => {
    const number = 'Give --items a whole number from 1 to 2000'
    const day = 'Give --by a day as year, month and day'
    const alone = 'Use --items and --by without --week or --sprint.'
    for (const [question, says] of [
      ...['', '0', '-5', '4.5', '1e3', '2001', '40; ls', '４０'].map(
        (items) => [{ items }, number] as const,
      ),
      ...[
        '',
        'soon',
        '31.03.2027',
        '2027-3-31',
        '2027-02-30',
        '2027-13-01',
      ].map((by) => [{ by }, day] as const),
      [{ items: '40', week: true }, alone],
      [{ by: '', sprint: true }, alone],
    ] as const) {
      told = []
      expect(await brief('Platform', steerloom({ one }), question)).toBe(
        EXIT.refused,
      )
      expect(told).toHaveLength(1)
      expect(told[0]).toContain(says)
    }
    expect(printed).toEqual([])
    expect(asked).toEqual([])
  })

  it('says which days it can answer for, and why a team has no forecast', async () => {
    for (const by of ['2026-12-31', '2025-03-31', '2028-01-01']) {
      expect(await brief('Platform', steerloom({ one }), { by })).toBe(
        EXIT.notFound,
      )
      expect(told.at(-1)).toBe(
        `No answer for ${by}: the forecast runs from 2027-01-01 to 2027-12-31.`,
      )
    }
    const unavailable = 'Only 4 items were completed.'
    const early = () =>
      answer({ ...body, forecast: { unavailable, basis: null } })
    expect(
      await brief('Platform', steerloom({ one: early }), { items: '40' }),
    ).toBe(EXIT.notFound)
    expect(told.at(-1)).toBe(`No forecast yet: ${unavailable}`)
    expect(printed).toEqual([])
  })

  it('says to restart a copy that does not know it yet', async () => {
    expect(await brief('Platform', steerloom(), { items: '40' })).toBe(
      EXIT.refused,
    )
    expect(printed).toEqual([])
    expect(told.at(-1)).toBe(
      'The Steerloom that is running does not know --items and --by yet. Restart it with: steerloom stop, then steerloom',
    )
  })
})

describe('when it cannot', () => {
  it('says how to start Steerloom, starts nothing and sends no key', async () => {
    const nobody = steerloom({ running: false })
    expect(await brief('Platform', nobody)).toBe(EXIT.notRunning)
    expect(await boardsCommand(copy(), printer, nobody)).toBe(EXIT.notRunning)
    expect(told[0]).toBe('Steerloom is not running. Start it with: steerloom')
    expect(asked.every((each) => each.key === undefined)).toBe(true)
  })

  it('names every command as it is typed on this computer', async () => {
    const own = { home, commands: commandsFor(OWN_FOLDER) }
    const asked = (name: string, ask: Ask, week = false) =>
      briefCommand(own, { name, sprint: false, week }, printer, ask)
    await asked('Platform', steerloom({ running: false }))
    await asked('', steerloom())
    await asked('Platform', steerloom(), true)
    await asked('Platform', steerloom({ list: answer({}, 403) }))
    await asked('Platform', steerloom({ own: false }))
    const typed = '~/.local/bin/steerloom'
    expect(told.filter((line) => line.includes(typed))).toEqual([
      `Steerloom is not running. Start it with: ${typed}`,
      `Which dashboard? Name one of these: ${typed} brief <name>`,
      `The Steerloom that is running does not know --week yet. Restart it with: ${typed} stop, then ${typed}`,
      `Steerloom did not answer this command. Restart it with: ${typed} stop, then ${typed}`,
      expect.stringContaining(`type ${typed} to replace it`),
    ])
    expect(told.join('\n')).not.toMatch(/(?<!bin\/)steerloom (?:stop|brief)/)
  })

  it('says to restart a copy that does not answer, or is from before this command', async () => {
    const list = answer({ error: 'Not allowed.' }, 403)
    expect(await brief('Platform', steerloom({ list }))).toBe(EXIT.refused)
    expect(told.at(-1)).toContain('Restart it with')
    rmSync(join(home, '.flowlens', 'access.key'))
    expect(await boardsCommand(copy(), printer, steerloom())).toBe(EXIT.refused)
    expect(told.at(-1)).toContain('type steerloom to replace it')
    expect(printed).toEqual([])
  })

  it('says there is no dashboard yet', async () => {
    expect(
      await boardsCommand(copy(), printer, steerloom({ dashboards: [] })),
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
  await boardsCommand(copy(), printer, steerloom({ dashboards }))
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
