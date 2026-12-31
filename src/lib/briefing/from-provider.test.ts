import { describe, expect, it } from 'vitest'
import { boardFromProvider } from './from-provider'
import { computeReport } from './report'

/* A Jira board as the server sends it: fictional, one finished story. */
function jiraPayload(extra: Record<string, unknown> = {}) {
  return {
    board: {
      id: '42',
      name: 'Delivery',
      columns: [
        {
          id: 'column-progress',
          name: 'In Progress',
          statuses: [{ id: '3', name: 'Development' }],
        },
        {
          id: 'column-done',
          name: 'Done',
          statuses: [{ id: '5', name: 'Done' }],
        },
      ],
    },
    issues: [
      {
        id: '10001',
        key: 'WEB-12',
        issueTypeId: '10000',
        issueTypeName: 'Story',
        createdAt: '2026-07-01T09:00:00Z',
        browseUrl: 'https://jira.example.invalid/browse/WEB-12',
        title: 'Fictional checkout story',
        currentStatus: { id: '5', name: 'Done' },
      },
    ],
    changes: [
      {
        issueId: '10001',
        changedAt: '2026-07-03T09:00:00Z',
        fromStatus: { id: '1', name: 'To Do' },
        toStatus: { id: '3', name: 'Development' },
      },
      {
        issueId: '10001',
        changedAt: '2026-07-05T09:00:00Z',
        fromStatus: { id: '3', name: 'Development' },
        toStatus: { id: '5', name: 'Done' },
      },
    ],
    ...extra,
  }
}

/* The same story, moved to other days. */
function story(id: string, created: string, done: string) {
  const { issues, changes } = jiraPayload()
  return {
    issue: { ...issues[0]!, id, key: `WEB-${id}`, createdAt: created },
    changes: [
      { ...changes[0]!, issueId: id, changedAt: created },
      { ...changes[1]!, issueId: id, changedAt: done },
    ],
  }
}
const board = async (...stories: ReturnType<typeof story>[]) =>
  boardFromProvider(
    { id: 'c_1', provider: 'jira' },
    '42',
    jiraPayload({
      issues: stories.map(({ issue }) => issue),
      changes: stories.flatMap(({ changes }) => changes),
    }),
  )
const inDays = (days: number) =>
  new Date(Date.now() + days * 86_400_000).toISOString()

describe('dates no board can have', () => {
  const usual = story('1', '2026-07-01T09:00:00Z', '2026-07-05T09:00:00Z')

  it('leaves those items out, with their history, and says so', async () => {
    const snapshot = await board(
      usual,
      story('2', '0001-01-01T00:00:00Z', '2026-07-05T09:00:00Z'),
      story('3', '2026-07-01T09:00:00Z', '9999-01-01T00:00:00Z'),
      story('4', '-200000-01-01T00:00:00Z', '+200000-01-01T00:00:00Z'),
    )
    expect(snapshot.issues.map(({ key }) => key)).toEqual(['WEB-1'])
    expect(new Set(snapshot.transitions.map((each) => each.issueId))).toEqual(
      new Set(snapshot.issues.map(({ id }) => id)),
    )
    expect(snapshot.historyWarnings?.at(-1)).toBe(
      '3 items were left out: a date in the history is before 1900 or in the future.',
    )
    const one = await board(
      usual,
      story('2', '0001-01-01T00:00:00Z', '2026-07-05T09:00:00Z'),
    )
    expect(one.historyWarnings?.at(-1)).toMatch(/^1 item was left out: /)
  })

  it('keeps old imports, and a server whose clock is a little ahead', async () => {
    const snapshot = await board(
      story('5', '1900-01-01T00:00:00Z', '2026-07-05T09:00:00Z'),
      story('6', '1970-01-01T00:00:00Z', '2026-07-05T09:00:00Z'),
      story('7', '2026-07-01T09:00:00Z', inDays(0.5)),
    )
    expect(snapshot.issues).toHaveLength(3)
    expect('historyWarnings' in snapshot).toBe(false)
    expect(
      (await board(usual, story('8', inDays(-3), inDays(2)))).issues,
    ).toHaveLength(1)
  })

  it('so no figure goes through thousands of empty weeks', async () => {
    const snapshot = await board(
      usual,
      story('2', '2026-06-01T09:00:00Z', '-200000-01-01T00:00:00Z'),
      story('3', '2026-07-01T09:00:00Z', '+200000-01-01T00:00:00Z'),
    )
    const report = computeReport(snapshot, {
      ticketTypes: [],
      windowDays: 3650,
      selectedColumnIds: snapshot.board.columns.map(({ id }) => id),
    })
    expect(JSON.stringify(report).length).toBeLessThan(1_000_000)
  })
})

describe('a board as the server read it', () => {
  it('says which Jira, which connection and which project it came from', async () => {
    const snapshot = await boardFromProvider(
      { id: 'c_1', provider: 'jira', jiraEdition: 'cloud', projectKey: 'WEB' },
      '42',
      jiraPayload(),
    )
    expect(snapshot.source).toMatchObject({
      kind: 'jira-cloud',
      connectionId: 'c_1',
      projectKey: 'WEB',
    })
    expect(snapshot.board.name).toBe('Delivery')
    expect(snapshot.issues.map((issue) => issue.key)).toEqual(['WEB-12'])
  })

  it('takes a Jira without an edition for Data Center', async () => {
    const snapshot = await boardFromProvider(
      { id: 'c_2', provider: 'jira' },
      '42',
      jiraPayload(),
    )
    expect(snapshot.source.kind).toBe('jira-data-center')
    expect(snapshot.source.connectionId).toBe('c_2')
  })

  it('keeps at most three history warnings, and only text', async () => {
    const snapshot = await boardFromProvider(
      { id: 'c_1', provider: 'jira' },
      '42',
      jiraPayload({
        historyWarnings: ['one', 2, 'two', null, 'three', 'four'],
      }),
    )
    expect(snapshot.historyWarnings).toEqual(['one', 'two', 'three'])
  })

  it('knows from when on the finished work of a large board is whole', async () => {
    const finishedFrom = '2025-12-28T09:00:00.000Z'
    const read = (sent: unknown) =>
      boardFromProvider(
        { id: 'c_1', provider: 'jira' },
        '42',
        jiraPayload({ finishedFrom: sent }),
      )
    expect((await read(finishedFrom)).finishedFrom).toBe(finishedFrom)
    expect(await read(undefined)).not.toHaveProperty('finishedFrom')
    expect(await read(42)).not.toHaveProperty('finishedFrom')
  })

  it('adds no warnings and no sprints when the board sent none', async () => {
    const snapshot = await boardFromProvider(
      { id: 'c_1', provider: 'jira' },
      '42',
      jiraPayload({ historyWarnings: 'not a list', sprints: 'not sprints' }),
    )
    expect('historyWarnings' in snapshot).toBe(false)
    expect('sprints' in snapshot).toBe(false)
  })

  it('marks a Trello board with its connection and the time it was read', async () => {
    const before = Date.now()
    const snapshot = await boardFromProvider(
      { id: 'c_3', provider: 'trello' },
      'b1',
      {
        board: { id: 'b1', name: 'Roadmap' },
        lists: [],
        cards: [],
        actions: [],
      },
    )
    expect(snapshot.source.connectionId).toBe('c_3')
    expect(snapshot.board.name).toBe('Roadmap')
    expect(Date.parse(snapshot.loadedAt)).toBeGreaterThanOrEqual(before)
  })

  it('goes by the time the server read the board, when it says it', async () => {
    const readAt = new Date(Date.now() - 9 * 60_000).toISOString()
    const from = (given: unknown) =>
      boardFromProvider(
        { id: 'c_1', provider: 'jira' },
        '42',
        jiraPayload({ issues: [], changes: [] }),
        { readAt: given },
      )
    expect((await from(readAt)).loadedAt).toBe(readAt)
    // Nothing that is not a time takes its place.
    for (const odd of [undefined, 'just now', 5, {}])
      expect(Date.now() - Date.parse((await from(odd)).loadedAt)).toBeLessThan(
        60_000,
      )
  })
})
