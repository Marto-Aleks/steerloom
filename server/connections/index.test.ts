import { afterEach, describe, expect, it, vi } from 'vitest'
import { JiraClient } from '../jira/jira-client'
import { TrelloClient } from '../trello/client'
import { AzureDevOpsClient } from '../azure-devops/client'
import {
  boardReader,
  boardsInMemory,
  forgetBoards,
  jiraConnection,
  readBoards,
  verifyNewConnection,
  type ConnectionRuntime,
} from '.'

const runtime: ConnectionRuntime = {
  proxyUrl: '',
  accessToken: async (id) => `fictional-access-${id}`,
}
const signal = new AbortController().signal
afterEach(() => vi.restoreAllMocks())

describe('new connections', () => {
  it('verifies Data Center access using the project from the pasted link', async () => {
    const boards = vi
      .spyOn(JiraClient.prototype, 'listBoards')
      .mockResolvedValue([])
    const secret = await verifyNewConnection(
      {
        provider: 'jira',
        name: ' Fictional Jira ',
        baseUrl: 'https://jira.example.invalid/projects/DEMO/summary',
        token: 'fictional-pat',
        apiKey: ' ',
      },
      runtime,
      signal,
    )
    expect(boards).toHaveBeenCalledWith('DEMO', signal)
    expect(secret).toEqual({
      provider: 'jira',
      jiraEdition: 'data-center',
      name: 'Fictional Jira',
      baseUrl: 'https://jira.example.invalid',
      projectKey: 'DEMO',
      token: 'fictional-pat',
    })
  })

  it('verifies Azure DevOps access with the project from the pasted board link', async () => {
    const verify = vi
      .spyOn(AzureDevOpsClient.prototype, 'verify')
      .mockResolvedValue('Web App')
    const secret = await verifyNewConnection(
      {
        provider: 'azure-devops',
        name: 'Fictional Boards',
        baseUrl:
          'https://dev.azure.com/contoso/web%20app/_boards/board/t/Checkout/Stories',
        token: 'fictional-pat',
      },
      runtime,
      signal,
    )
    expect(verify).toHaveBeenCalledWith(signal)
    // The project name is stored as Azure DevOps spells it.
    expect(secret).toEqual({
      provider: 'azure-devops',
      name: 'Fictional Boards',
      baseUrl: 'https://dev.azure.com/contoso',
      project: 'Web App',
      token: 'fictional-pat',
    })
  })

  it('asks for the Azure DevOps project when the link has none', async () => {
    const verify = vi.spyOn(AzureDevOpsClient.prototype, 'verify')
    await expect(
      verifyNewConnection(
        {
          provider: 'azure-devops',
          name: 'X',
          baseUrl: 'https://dev.azure.com/contoso',
          token: 'fictional-pat',
        },
        runtime,
      ),
    ).rejects.toThrow('Paste a link that includes the project')
    expect(verify).not.toHaveBeenCalled()
  })

  it('rejects unsafe or incomplete input before contacting a provider', async () => {
    const jira = vi.spyOn(JiraClient.prototype, 'listBoards')
    const trello = vi.spyOn(TrelloClient.prototype, 'boards')
    const base = {
      provider: 'jira',
      name: 'Fictional',
      baseUrl: 'https://jira.example.invalid/projects/DEMO',
      token: 'fictional-pat',
    }
    await expect(
      verifyNewConnection(
        { ...base, baseUrl: 'https://fictional.atlassian.net/browse/DEMO-1' },
        runtime,
      ),
    ).rejects.toThrow('Connect with Atlassian')
    await expect(
      verifyNewConnection({ ...base, token: 'a\r\nX-Injected: 1' }, runtime),
    ).rejects.toThrow('Invalid Jira credentials.')
    await expect(
      verifyNewConnection({ ...base, localId: 'machine' }, runtime),
    ).rejects.toThrow('Jira link and token')
    await expect(
      verifyNewConnection({ ...base, name: '' }, runtime),
    ).rejects.toThrow('Complete the required connection fields.')
    await expect(
      verifyNewConnection(
        { provider: 'trello', name: 'Board', apiKey: 'key!', token: 'tok' },
        runtime,
      ),
    ).rejects.toThrow('Trello API key')
    await expect(
      verifyNewConnection({ provider: 'other', name: 'X' }, runtime),
    ).rejects.toThrow('Choose Jira, Trello or Azure DevOps.')
    expect(jira).not.toHaveBeenCalled()
    expect(trello).not.toHaveBeenCalled()
  })
})

describe('saved Jira connections', () => {
  const dataCenter = {
    provider: 'jira' as const,
    name: 'Fictional',
    baseUrl: 'https://jira.example.invalid',
    projectKey: 'DEMO',
    token: 'fictional-pat',
  }

  it('routes Cloud through its OAuth token and validates the cloud ID', async () => {
    const cloud = jiraConnection(
      'c1',
      {
        ...dataCenter,
        jiraEdition: 'cloud',
        cloudId: 'fictional-cloud',
        token: 'stored-access',
      },
      runtime,
    )
    expect(cloud).toMatchObject({
      cloud: true,
      baseUrl: 'https://api.atlassian.com/ex/jira/fictional-cloud',
      pat: '',
      projectKeys: ['DEMO'],
    })
    expect(await cloud.accessToken!()).toBe('fictional-access-c1')
    expect(() =>
      jiraConnection(
        'c1',
        { ...dataCenter, jiraEdition: 'cloud', cloudId: '../x' },
        runtime,
      ),
    ).toThrow('Reconnect Jira Cloud.')
  })

  it('refuses legacy machine connections and private hosts when hosted', () => {
    expect(() =>
      jiraConnection('j1', { ...dataCenter, localId: 'machine' }, runtime),
    ).toThrow('removed machine configuration')
    expect(() =>
      jiraConnection(
        'j1',
        { ...dataCenter, baseUrl: 'https://127.0.0.1' },
        { ...runtime, requirePublicJira: true },
      ),
    ).toThrow()
    expect(
      jiraConnection(
        'j1',
        { ...dataCenter, baseUrl: 'https://127.0.0.1' },
        runtime,
      ).baseUrl,
    ).toBe('https://127.0.0.1')
  })

  it('keeps the assistant’s board reads inside the connection scope', () => {
    expect(() =>
      boardReader(
        'j1',
        dataCenter,
        { connectionId: 'j1', projectKey: 'OTHER' },
        runtime,
      ),
    ).toThrow('outside this connection')
    expect(() =>
      boardReader(
        'j1',
        dataCenter,
        {
          provider: 'trello',
          connectionId: 'j1',
          projectKey: 'CARD',
          boardId: 'b',
        },
        runtime,
      ),
    ).toThrow('Invalid Trello investigation scope.')
    expect(() =>
      boardReader(
        'j1',
        dataCenter,
        {
          provider: 'azure-devops',
          connectionId: 'j1',
          projectKey: 'ADO',
          boardId: '00000000-0000-0000-0000-000000000000',
        },
        runtime,
      ),
    ).toThrow('Invalid Azure DevOps investigation scope.')
  })
})

describe('recent boards', () => {
  it('says when a board was read, also when it comes from memory', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-24T10:00:00.000Z') })
    try {
      vi.spyOn(console, 'info').mockImplementation(() => undefined)
      const history = vi
        .spyOn(TrelloClient.prototype, 'history')
        .mockResolvedValue({ cards: [], actions: [] } as never)
      const secret = {
        provider: 'trello' as const,
        name: 'Fictional Trello',
        apiKey: 'fictional-key',
        token: 'fictional-token',
      }
      const read = (fresh = false) =>
        readBoards('c-read-at', secret, runtime, 'b1', signal, undefined, fresh)
      expect(await read()).toMatchObject({ readAt: '2026-12-24T10:00:00.000Z' })
      // Nine minutes later the same copy is given: still read at ten.
      vi.setSystemTime(new Date('2026-12-24T10:09:00.000Z'))
      expect(await read()).toMatchObject({ readAt: '2026-12-24T10:00:00.000Z' })
      expect(history).toHaveBeenCalledTimes(1)
      expect(await read(true)).toMatchObject({
        readAt: '2026-12-24T10:09:00.000Z',
      })
      expect(history).toHaveBeenCalledTimes(2)
    } finally {
      forgetBoards('c-read-at')
      vi.useRealTimers()
    }
  })

  it('serves a board loaded minutes ago from memory, unless asked to refresh', async () => {
    const load = vi
      .spyOn(JiraClient.prototype, 'loadBoard')
      .mockResolvedValue({ board: { id: '7' } } as never)
    const secret = {
      provider: 'jira' as const,
      jiraEdition: 'data-center' as const,
      name: 'Fictional',
      baseUrl: 'https://jira.example.invalid',
      projectKey: 'DEMO',
      token: 'fictional-pat',
    }
    const id = `conn-${Math.random()}`
    const steps: string[] = []
    const first = await readBoards(id, secret, runtime, '7', signal, (event) =>
      steps.push(event.step),
    )
    const again = await readBoards(id, secret, runtime, '7', signal, (event) =>
      steps.push(event.step),
    )
    expect(load).toHaveBeenCalledTimes(1)
    expect(again).toEqual(first)
    // The second answer still ends the progress so the browser moves on.
    expect(steps.at(-1)).toBe('done')
    await readBoards(id, secret, runtime, '7', signal, undefined, true)
    expect(load).toHaveBeenCalledTimes(2)
    forgetBoards(id)
    await readBoards(id, secret, runtime, '7', signal)
    expect(load).toHaveBeenCalledTimes(3)
  })

  describe('leave memory', () => {
    const jira = {
      provider: 'jira' as const,
      jiraEdition: 'data-center' as const,
      name: 'Fictional',
      baseUrl: 'https://jira.example.invalid',
      projectKey: 'DEMO',
      token: 'fictional-pat',
    }
    afterEach(() => vi.useRealTimers())

    it('ten minutes after the read, though nobody asks for the board again', async () => {
      vi.useFakeTimers()
      vi.spyOn(JiraClient.prototype, 'loadBoard').mockResolvedValue({
        board: { id: '7' },
      } as never)
      const others = boardsInMemory()
      const id = `conn-${Math.random()}`
      await readBoards(id, jira, runtime, '7', signal)
      vi.advanceTimersByTime(6 * 60_000)
      // A refresh starts the ten minutes again.
      await readBoards(id, jira, runtime, '7', signal, undefined, true)
      vi.advanceTimersByTime(10 * 60_000 - 1)
      expect(boardsInMemory()).toBe(others + 1)
      vi.advanceTimersByTime(1)
      expect(boardsInMemory()).toBe(others)
    })

    it('only for a newer read: a slow one never replaces a refresh', async () => {
      vi.useFakeTimers()
      const arrive: Array<(payload: never) => void> = []
      const load = vi
        .spyOn(JiraClient.prototype, 'loadBoard')
        .mockImplementation(
          () => new Promise((resolve) => arrive.push(resolve)) as never,
        )
      const id = `conn-${Math.random()}`
      const slow = readBoards(id, jira, runtime, '7', signal)
      vi.advanceTimersByTime(1000)
      const refresh = readBoards(
        id,
        jira,
        runtime,
        '7',
        signal,
        undefined,
        true,
      )
      arrive[1]!({ board: { id: '7', name: 'After' } } as never)
      await refresh
      arrive[0]!({ board: { id: '7', name: 'Before' } } as never)
      await slow
      const kept = await readBoards(id, jira, runtime, '7', signal)
      expect(kept).toMatchObject({
        payload: { board: { id: '7', name: 'After' } },
      })
      expect(load).toHaveBeenCalledTimes(2)
    })

    it('when their connection is removed, also a board still being read', async () => {
      let arrive: (payload: never) => void = () => undefined
      const load = vi
        .spyOn(JiraClient.prototype, 'loadBoard')
        .mockImplementation(
          () => new Promise((resolve) => (arrive = resolve)) as never,
        )
      const others = boardsInMemory()
      const [id, kept] = [`conn-${Math.random()}`, `conn-${Math.random()}`]
      const read = readBoards(id, jira, runtime, '7', signal)
      const finish = arrive
      const other = readBoards(kept, jira, runtime, '7', signal)
      forgetBoards(id)
      finish({ board: { id: '7' } } as never)
      arrive({ board: { id: '7' } } as never)
      await Promise.all([read, other])
      // Only the connection that is still there keeps its board.
      expect(boardsInMemory()).toBe(others + 1)
      const again = readBoards(id, jira, runtime, '7', signal)
      expect(load).toHaveBeenCalledTimes(3)
      arrive({ board: { id: '7' } } as never)
      await again
    })
  })

  it('leaves one line per read in the log: counts and time, never content', async () => {
    const lines: string[] = []
    vi.spyOn(console, 'info').mockImplementation((line) => {
      lines.push(String(line))
    })
    const item = { key: 'PAY-123', title: 'Payments roadmap' }
    vi.spyOn(JiraClient.prototype, 'loadBoard').mockResolvedValue({
      board: { id: '7', name: 'Fictional board' },
      issues: [item, item, item],
      changes: [item, item, item, item, item],
    } as never)
    vi.spyOn(TrelloClient.prototype, 'history').mockResolvedValue({
      board: { id: 'b', name: 'Fictional board' },
      cards: [item],
      actions: [item, item],
    } as never)
    vi.spyOn(AzureDevOpsClient.prototype, 'history').mockResolvedValue({
      board: { id: 't', name: 'Fictional board' },
      items: [
        { ...item, revisions: [item, item] },
        { ...item, revisions: [item] },
      ],
    } as never)
    const jira = {
      provider: 'jira' as const,
      jiraEdition: 'data-center' as const,
      name: 'Fictional',
      baseUrl: 'https://jira.example.invalid',
      projectKey: 'DEMO',
      token: 'fictional-pat',
    }
    const id = `conn-${Math.random()}`
    await readBoards(id, jira, runtime, '7', signal)
    // The same board again, from memory: nothing was read, nothing is logged.
    await readBoards(id, jira, runtime, '7', signal)
    await readBoards(
      id,
      {
        provider: 'trello',
        name: 'Fictional',
        apiKey: 'fictional-key',
        token: 'fictional-token',
      },
      runtime,
      'b',
      signal,
    )
    await readBoards(
      id,
      {
        provider: 'azure-devops',
        name: 'Fictional',
        baseUrl: 'https://dev.azure.com/fictional/Project',
        project: 'Project',
        token: 'fictional-pat',
      },
      runtime,
      't',
      signal,
    )
    expect(lines).toHaveLength(3)
    expect(lines[0]).toMatch(
      /^\[board\] read jira · 3 items · 5 changes · \d+\.\d s$/,
    )
    expect(lines[1]).toMatch(
      /^\[board\] read trello · 1 item · 2 changes · \d+\.\d s$/,
    )
    expect(lines[2]).toMatch(
      /^\[board\] read azure-devops · 2 items · 3 changes · \d+\.\d s$/,
    )
    for (const line of lines)
      for (const text of [
        'PAY-123',
        'Payments',
        'Fictional',
        'example.invalid',
        'DEMO',
        'fictional',
      ])
        expect(line).not.toContain(text)
  })

  it('logs a read that failed or was stopped by its kind, never its text', async () => {
    const lines: string[] = []
    vi.spyOn(console, 'info').mockImplementation((line) => {
      lines.push(String(line))
    })
    class FictionalUpstreamError extends Error {
      readonly status = 401
      constructor() {
        super('jira.example.invalid refused PAY-123')
        this.name = 'FictionalUpstreamError'
      }
    }
    vi.spyOn(JiraClient.prototype, 'loadBoard').mockRejectedValue(
      new FictionalUpstreamError(),
    )
    const jira = {
      provider: 'jira' as const,
      jiraEdition: 'data-center' as const,
      name: 'Fictional',
      baseUrl: 'https://jira.example.invalid',
      projectKey: 'DEMO',
      token: 'fictional-pat',
    }
    const id = `conn-${Math.random()}`
    await expect(readBoards(id, jira, runtime, '7', signal)).rejects.toThrow(
      'refused',
    )
    const stopped = new AbortController()
    stopped.abort()
    await expect(
      readBoards(id, jira, runtime, '7', stopped.signal),
    ).rejects.toThrow()
    expect(lines).toHaveLength(2)
    expect(lines[0]).toMatch(
      /^\[board\] read jira failed · \d+\.\d s · FictionalUpstreamError 401$/,
    )
    expect(lines[1]).toMatch(/^\[board\] read jira stopped · \d+\.\d s$/)
    for (const line of lines) {
      expect(line).not.toContain('example.invalid')
      expect(line).not.toContain('PAY-123')
    }
  })
})
