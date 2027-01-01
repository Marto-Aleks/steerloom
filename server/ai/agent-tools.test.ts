// @vitest-environment node
import { expect, it } from 'vitest'
import type { AiItemPullRequests } from '../../src/lib/ai/pull-request-evidence'
import type { AiReportContext } from '../../src/lib/ai/report-context'
import {
  finishDates,
  itemsByDay,
  type ThroughputForecast,
} from '../../src/lib/statistics/forecast'
import { JiraUpstreamError } from '../jira/jira-client'
import {
  boardTools,
  calculationTools,
  codeTool,
  describeToolCall,
  newToolUsage,
  readsTheBoard,
  runBoardTool,
  runCalculation,
  runCodeTool,
  TOOL_BUDGET,
} from './agent-tools'
import type { BoardReader, BoardSearch } from './board-reader'
import { EVAL_CONTEXT } from './eval/board'

const lookup: AiItemPullRequests[] = [
  {
    key: 'FLOW-1',
    stage: 'In progress',
    daysInStage: 40,
    code: 'coding',
    branchLastCommitDaysAgo: 30,
    codeQuietDays: 30,
    pullRequests: [],
  },
  {
    key: 'FLOW-2',
    stage: 'Review',
    code: 'review',
    pullRequests: [
      {
        ref: 'acme/web#7',
        state: 'open',
        readyDaysAgo: 6,
        changesRequested: 0,
        comments: 3,
      },
    ],
  },
]
const call = (keys: unknown) => ({ id: 'c1', name: 'get_code', args: { keys } })

it('describes a read-only lookup that names no people', () => {
  const tool = codeTool('FLOW-12')
  expect(tool.name).toBe('get_code')
  expect(tool.description).toMatch(/read-only/)
  expect(tool.description).toMatch(/No people and no comment text/)
})

it('returns the trail of the asked keys and names the ones with no code', () => {
  const usage = newToolUsage()
  const result = JSON.parse(
    runCodeTool(lookup, call(['flow-2', 'FLOW-9']), usage).content,
  ) as { items: AiItemPullRequests[]; no_code_found: string[] }
  expect(result.items.map((item) => item.key)).toEqual(['FLOW-2'])
  expect(result.no_code_found).toEqual(['FLOW-9'])
  expect(usage.code).toBe(2)
})

it('stops at the per-answer budget', () => {
  const usage = { ...newToolUsage(), code: 30 }
  expect(runCodeTool(lookup, call(['FLOW-1']), usage).content).toMatch(
    /limit for this answer is used up/,
  )
  expect(runCodeTool(lookup, call([]), newToolUsage()).content).toMatch(
    /Give item keys/,
  )
})

it('asks for a yes before board reads only: calculations and the loaded code trail need none', () => {
  expect(['get_items', 'search_items'].map(readsTheBoard)).toEqual([true, true])
  expect(
    [
      'get_code',
      'sprint_what_if',
      'finish_dates_what_if',
      'compare_periods',
    ].map(readsTheBoard),
  ).toEqual([false, false, false, false])
  // A tool nobody has named yet asks, until it is decided otherwise.
  expect(readsTheBoard('get_comments')).toBe(true)
})

it('never drops the parent from a search: everything found would pass as its items', async () => {
  const asked: BoardSearch[] = []
  const board = (label: string): BoardReader => ({
    label,
    keyExample: 'FLOW-12',
    normaliseKey: (key) => (/^flow-\d+$/i.test(key) ? key.toUpperCase() : null),
    items: () => Promise.resolve({ items: [], unavailable: [] }),
    search: (query) => {
      asked.push(query)
      return Promise.resolve({ items: [], total: 0, more: false })
    },
  })
  const usage = newToolUsage()
  const under = async (label: string, parent: string) =>
    JSON.parse(
      (
        await runBoardTool(
          board(label),
          { id: 'c1', name: 'search_items', args: { parent } },
          usage,
        )
      ).result.content,
    ) as { error?: string; searched?: string }

  expect((await under('Jira', 'flow-7')).searched).toBe('items under FLOW-7')
  expect((await under('Jira', 'Checkout renewal')).error).toMatch(
    /^"Checkout renewal" is no item key\. Find the parent by its title first/,
  )
  expect((await under('Trello', 'FLOW-7')).error).toMatch(
    /^Trello has no cards under a card\./,
  )
  expect(asked.map(({ parent }) => parent)).toEqual(['FLOW-7'])
  // Only an answer counts against the limit.
  expect(usage.searches).toBe(1)

  const offered = (label: string) =>
    JSON.stringify(
      boardTools(board(label)).find(({ name }) => name === 'search_items'),
    )
  expect(offered('Jira')).toMatch(/"parent":.*epic|epic.*"parent":/)
  expect(offered('Trello')).not.toMatch(/parent|epic/)
})

it('keeps the company’s addresses from the AI service when a board cannot be read', async () => {
  const told = async (caught: unknown) => {
    const reader: BoardReader = {
      label: 'Jira',
      keyExample: 'FLOW-12',
      normaliseKey: (key) => key,
      items: () => Promise.reject(caught as Error),
      search: () => Promise.reject(caught as Error),
    }
    const run = await runBoardTool(
      reader,
      { id: 'c1', name: 'search_items', args: { status: 'Nowhere' } },
      newToolUsage(),
    )
    return (JSON.parse(run.result.content) as { error: string }).error
  }
  for (const caught of [
    new JiraUpstreamError(
      502,
      'Ask IT for an exception for jira.example.invalid.',
      'unreachable',
    ),
    new JiraUpstreamError(
      403,
      'Your organisation allows only: jira.example.invalid.',
      'not-allowed',
    ),
    new Error('getaddrinfo ENOTFOUND jira.example.invalid'),
    'jira.example.invalid',
    undefined,
  ])
    expect(await told(caught)).toBe(
      'Jira could not be read just now. Answer with what you have, and say which items you could not check.',
    )
  // What it asked for in the wrong way, it is told, and can ask better.
  const wrong = 'Jira could not run this: The status “Nowhere” does not exist.'
  expect(await told(new JiraUpstreamError(400, wrong))).toBe(wrong)
})

/** Read on 8 November: two items a week since January, six since October. */
const team: AiReportContext = {
  ...EVAL_CONTEXT,
  finishedWork: {
    from: '2026-01-05',
    items: Array.from({ length: 44 }, (_, week) =>
      Array.from(
        { length: week >= 38 ? 6 : 2 },
        (_, item): [number, number] => [7 * week + item, 3 + (item % 2)],
      ),
    ).flat(),
  },
}
const compare = (args: Record<string, unknown>, usage = newToolUsage()) =>
  JSON.parse(
    runCalculation(team, { id: 'c1', name: 'compare_periods', args }, usage)
      .content,
  ) as Record<string, unknown>

it('offers the comparison where finished work came with the report', () => {
  const offered = (context: AiReportContext) =>
    calculationTools(context, 'EVAL-1').map((tool) => tool.name)
  expect(offered(team)).toContain('compare_periods')
  expect(offered({ ...team, finishedWork: undefined })).not.toContain(
    'compare_periods',
  )
  expect(
    offered({ ...team, finishedWork: { from: '2026-01-05', items: [] } }),
  ).not.toContain('compare_periods')
  // The model learns what today is, and how far back it may ask.
  const tool = calculationTools(team, 'EVAL-1').find(
    ({ name }) => name === 'compare_periods',
  )!
  expect(tool.description).toContain('Today is 2026-11-08')
  expect(tool.description).toContain('known from 2026-01-05')
})

it('compares two periods in code, with a verdict for each figure', () => {
  const usage = newToolUsage()
  expect(compare({ after_start: '2026-09-28' }, usage)).toEqual({
    earlier: {
      from: '2026-08-17',
      to: '2026-09-27',
      days: 42,
      itemsFinished: 12,
    },
    later: {
      from: '2026-09-28',
      to: '2026-11-08',
      days: 42,
      itemsFinished: 36,
    },
    itemsFinishedPerWeek: {
      before: 2,
      after: 6,
      verdict: 'up',
      usualFrom: expect.any(Number) as number,
      usualTo: expect.any(Number) as number,
    },
    typicalTimeDays: expect.objectContaining({
      verdict: 'no clear change',
    }) as unknown,
    percentile85Days: expect.objectContaining({
      verdict: 'no clear change',
    }) as unknown,
    note: expect.stringContaining('Only "up" and "down" are changes') as string,
  })
  expect(usage.calculations).toBe(1)
})

it('says what is wrong with the asked periods, so the model can ask better', () => {
  const usage = newToolUsage()
  expect(compare({}, usage).error).toContain('yyyy-mm-dd')
  expect(compare({ after_start: '2026-11-05' }, usage).error).toContain(
    'at least 7 days',
  )
  expect(compare({ after_start: '2026-01-12' }, usage).error).toContain(
    'too early to tell',
  )
  // Only a comparison made counts against the limit.
  expect(usage.calculations).toBe(0)
  usage.calculations = TOOL_BUDGET.calculations
  expect(compare({ after_start: '2026-09-28' }, usage).error).toContain(
    'limit for this answer is used up',
  )
})

it('says in one line what it compares', () => {
  const line = (args: Record<string, unknown>) =>
    describeToolCall({} as BoardReader, {
      id: 'c1',
      name: 'compare_periods',
      args,
    })
  expect(line({ after_start: '2026-10-01' })).toBe(
    'Compare the time since 1 Oct 2026 with the time before',
  )
  expect(line({ after_start: '2026-10-01', after_end: '2026-10-31' })).toBe(
    'Compare the time since 1 Oct 2026 until 31 Oct 2026 with the time before',
  )
  expect(line({ after_start: 'soon' })).toBe(
    'Compare the time since then with the time before',
  )
})

/** What the forecast tool answers on the test board, read on 8 November. */
const finish = (args: Record<string, unknown>, usage = newToolUsage()) =>
  JSON.parse(
    runCalculation(
      EVAL_CONTEXT,
      { id: 'c1', name: 'finish_dates_what_if', args },
      usage,
    ).content,
  ) as Record<string, unknown>

it('answers for a number of items, for a day, and for both, as the forecast card does', () => {
  const { basis, sampledDaily } =
    EVAL_CONTEXT.forecast as ThroughputForecast & {
      sampledDaily: number[]
    }
  const usage = newToolUsage()
  const both = finish({ items: 40, by_day: '2027-03-31' }, usage)
  // The card's own two functions, on the days it shows them for.
  const dates = finishDates(sampledDaily, basis.sampleStart, 40)
  const byDay = itemsByDay(sampledDaily, basis.sampleStart, '2027-03-31')
  expect(both).toEqual({
    items: 40,
    finished_by: {
      '50_percent_confidence': dates.p50,
      '70_percent_confidence': dates.p70,
      '85_percent_confidence': dates.p85,
      '95_percent_confidence': dates.p95,
    },
    by_day: '2027-03-31',
    items_finished_by_then: {
      at_least_with_85_percent_confidence: byDay.atLeastItemsP85,
      about_with_50_percent_confidence: byDay.itemsP50,
    },
    chance_percent_of_so_many_by_then: 43,
    today: {
      items_in_progress: 11,
      as_many_finished_by: {
        '50_percent_confidence': '2026-12-22',
        '85_percent_confidence': '2027-01-22',
      },
    },
    based_on: {
      from: '2026-09-13',
      to: '2026-11-08',
      days: 56,
      items_finished: 15,
    },
    note: expect.stringContaining('whichever they are') as string,
  })
  expect(usage.calculations).toBe(1)

  // One question at a time: nothing is said about the other.
  const items = finish({ items: 40 })
  expect(items).toMatchObject({ finished_by: both.finished_by })
  expect(items).not.toHaveProperty('by_day')
  expect(items).not.toHaveProperty('chance_percent_of_so_many_by_then')
  const day = finish({ by_day: '2027-03-31' })
  expect(day).toMatchObject({
    items_finished_by_then: both.items_finished_by_then,
  })
  expect(day).not.toHaveProperty('finished_by')
})

it('says in words why a day or a number cannot be answered', () => {
  const usage = newToolUsage()
  const error = (args: Record<string, unknown>) => finish(args, usage).error
  expect(error({ by_day: '2026-10-31' })).toMatch(
    /^2026-10-31 does not lie ahead: .* read on 2026-11-08, .* from 2026-11-09 to 2027-11-08\./,
  )
  expect(error({ items: 40, by_day: '2028-03-31' })).toMatch(
    /^2028-03-31 is more than a year away: /,
  )
  expect(error({ by_day: 'end of March' })).toContain('yyyy-mm-dd')
  expect(error({ items: 0 })).toContain('from 1 to 2000')
  expect(error({})).toContain('"items", "by_day", or both')
  // Only an answer counts against the limit.
  expect(usage.calculations).toBe(0)
})

it('tells the model what the forecast counts, and which days it knows', () => {
  const tool = calculationTools(EVAL_CONTEXT, 'EVAL-1').find(
    ({ name }) => name === 'finish_dates_what_if',
  )!
  expect(tool.description).toContain('whichever they are')
  expect(tool.description).toContain('One project is usually later')
  expect(tool.description).toContain('The board was read on 2026-11-08')
  expect(JSON.stringify(tool.parameters)).toContain(
    'from 2026-11-09 to 2027-11-08',
  )
  // Without the sampled days there is nothing to calculate from.
  expect(
    calculationTools(
      { ...EVAL_CONTEXT, forecast: { unavailable: 'Too little.' } },
      'EVAL-1',
    ).map(({ name }) => name),
  ).not.toContain('finish_dates_what_if')
})

it('says in one line what it forecasts', () => {
  const line = (args: Record<string, unknown>) =>
    describeToolCall({} as BoardReader, {
      id: 'c1',
      name: 'finish_dates_what_if',
      args,
    })
  expect(line({ items: 40 })).toBe('Forecast when 40 items would be finished')
  expect(line({ items: 1 })).toBe('Forecast when 1 item would be finished')
  expect(line({ by_day: '2027-03-31' })).toBe(
    'Forecast how many items are finished by 31 Mar 2027',
  )
  expect(line({ items: 40, by_day: '2027-03-31' })).toBe(
    'Forecast whether 40 items are finished by 31 Mar 2027',
  )
  expect(line({ items: 'many', by_day: 'soon' })).toBe(
    'Forecast when these items would be finished',
  )
})
