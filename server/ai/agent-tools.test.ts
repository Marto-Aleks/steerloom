// @vitest-environment node
import { expect, it } from 'vitest'
import type { AiItemPullRequests } from '../../src/lib/ai/pull-request-evidence'
import { JiraUpstreamError } from '../jira/jira-client'
import {
  codeTool,
  newToolUsage,
  readsTheBoard,
  runBoardTool,
  runCodeTool,
} from './agent-tools'
import type { BoardReader } from './board-reader'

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
    ['get_code', 'sprint_what_if', 'finish_dates_what_if'].map(readsTheBoard),
  ).toEqual([false, false, false])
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
