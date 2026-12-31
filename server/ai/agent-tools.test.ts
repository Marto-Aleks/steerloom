// @vitest-environment node
import { expect, it } from 'vitest'
import type { AiItemPullRequests } from '../../src/lib/ai/pull-request-evidence'
import type { AiReportContext } from '../../src/lib/ai/report-context'
import { JiraUpstreamError } from '../jira/jira-client'
import {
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
import type { BoardReader } from './board-reader'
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
