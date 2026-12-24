import { describe, expect, it } from 'vitest'
import { boardFromProvider } from './from-provider'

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
})
