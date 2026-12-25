import type { TrelloBoardHistory } from '../lib/data-source/trello'
import {
  BOARD_PROGRESS,
  foundDetail,
  historyDetail,
} from '../lib/workspace/board-progress'
import { demoSnapshot } from '../lib/workspace/demo'
import { calmDemoSnapshot } from '../lib/workspace/demo-calm'
import {
  defaultMetrics,
  type SavedDashboard,
  type WorkspaceConnection,
} from '../lib/workspace/model'
import type { FlowBoardSnapshot } from '../types'

/*
 * Fictional boards behind the opening screen in review mode: read from a
 * pretend Trello, one after the other, with the progress a real board gives.
 *   ?review=teams                three teams, one of each status
 *   ?review=teams&case=one       one team: its briefing opens by itself
 *   ?review=teams&case=two       two teams, beside "Connect another board"
 *   ?review=teams&case=many      seven teams, one with a changed workflow and
 *                                one that cannot be read
 *   ?review=teams&case=offline   nothing answers
 */

const DAY = 86_400_000

export const TEAM_CONNECTIONS: WorkspaceConnection[] = [
  { id: 'review-trello', name: 'Company Trello', provider: 'trello' },
]

/** Review takes most of the time here, and nearly everything waits in it. */
function piledUp(): FlowBoardSnapshot {
  const calm = calmDemoSnapshot()
  const at = (days: number) =>
    new Date(Date.parse(calm.loadedAt) - days * DAY).toISOString()
  const entered = (item: string, status: string) =>
    Date.parse(
      calm.transitions.find(
        ({ issueId, statusId }) => issueId === item && statusId === status,
      )?.enteredAt ?? '',
    )
  const waiting = [2.1, 1.8, 1.4, 1.2, 0.9]
  return {
    ...calm,
    issues: [
      ...calm.issues,
      ...waiting.map((days, index) => ({
        ...calm.issues[index]!,
        id: `pile-${index}`,
        key: `PILE-${index + 1}`,
        createdAt: at(days + 2.2),
      })),
    ],
    transitions: [
      ...calm.transitions.map((move) => {
        const started = entered(move.issueId, 'progress')
        const done = entered(move.issueId, 'done')
        return move.statusId === 'review' && done
          ? {
              ...move,
              enteredAt: new Date(
                started + 0.35 * (done - started),
              ).toISOString(),
            }
          : move
      }),
      ...waiting.flatMap((days, index) =>
        [
          { statusId: 'todo', enteredAt: at(days + 2.2) },
          { statusId: 'progress', enteredAt: at(days + 1.2) },
          { statusId: 'review', enteredAt: at(days) },
        ].map((move) => ({ issueId: `pile-${index}`, ...move })),
      ),
    ],
  }
}

const TEAMS: Record<string, { name: string; board: () => FlowBoardSnapshot }> =
  {
    checkout: { name: 'Checkout', board: () => demoSnapshot() },
    mobile: { name: 'Mobile app', board: piledUp },
    platform: { name: 'Platform', board: () => calmDemoSnapshot() },
    search: { name: 'Search and recommendations', board: piledUp },
    payments: { name: 'Payments', board: () => calmDemoSnapshot() },
    changed: { name: 'Loyalty', board: () => demoSnapshot() },
    closed: { name: 'Partner portal', board: () => calmDemoSnapshot() },
  }
const MANY = Object.keys(TEAMS)

const COUNTED: Record<string, number> = { one: 1, two: 2, many: MANY.length }

export const teamDashboards = (which: string | null): SavedDashboard[] =>
  MANY.slice(0, COUNTED[which ?? ''] ?? 3).map((id) => ({
    id: `review:${id}`,
    name: TEAMS[id]!.name,
    connectionId: 'review-trello',
    provider: 'trello',
    boardId: id,
    filters: {
      selectedColumnIds:
        id === 'changed'
          ? ['a-stage-that-is-gone']
          : id === 'checkout'
            ? ['stage-1', 'stage-2']
            : ['progress', 'review'],
      windowDays: 30,
      ticketTypes: [],
    },
    metrics: defaultMetrics,
  }))

/** The board as Trello tells it: lists, cards and the moves between lists. */
function asTrello({
  board,
  issues,
  transitions,
}: FlowBoardSnapshot): TrelloBoardHistory {
  return {
    board: { id: board.id, name: board.name },
    lists: board.columns.map(({ id, name }, pos) => ({ id, name, pos })),
    cards: issues.map((issue, index) => ({
      id: issue.id,
      idShort: index + 1,
      idList: transitions.filter(({ issueId }) => issueId === issue.id).at(-1)!
        .statusId,
      closed: false,
      name: issue.title,
      idMembers: issue.assignee ? [issue.assignee] : [],
    })),
    actions: issues.flatMap(({ id }) =>
      transitions
        .filter(({ issueId }) => issueId === id)
        .map((move, index, moves) => ({
          id: `${id}-${index}`,
          type: index ? 'updateCard' : 'createCard',
          date: move.enteredAt,
          data: index
            ? {
                card: { id },
                listAfter: { id: move.statusId },
                old: { idList: moves[index - 1]!.statusId },
              }
            : { card: { id }, list: { id: move.statusId } },
        })),
    ),
    members: [...new Set(issues.flatMap(({ assignee }) => assignee ?? []))].map(
      (name) => ({ id: name, name }),
    ),
  }
}

/** One board's answer, streamed with progress as the real server does. */
export function answerBoard(
  boardId: string,
  which: string | null,
  signal?: AbortSignal | null,
): Response {
  const team = TEAMS[boardId]
  const encoder = new TextEncoder()
  const lines = async function* () {
    const pause = (ms: number) =>
      new Promise((resolve) => window.setTimeout(resolve, ms))
    yield { type: 'progress', ...BOARD_PROGRESS.board }
    await pause(300)
    if (which === 'offline' || boardId === 'closed' || !team) {
      yield which === 'offline'
        ? {
            type: 'error',
            status: 502,
            reason: 'unreachable',
            error:
              'Trello could not be reached. Check your VPN or internet connection, then try again.',
          }
        : {
            type: 'error',
            status: 403,
            error: 'This Trello account cannot open the board any more.',
          }
      return
    }
    const board = team.board()
    const total = board.issues.length
    yield {
      type: 'progress',
      ...BOARD_PROGRESS.items,
      detail: foundDetail(total),
    }
    for (let done = 0; done < total; done += 15) {
      yield {
        type: 'progress',
        ...BOARD_PROGRESS.history,
        detail: historyDetail(done, total),
        done,
        total,
      }
      await pause(150)
    }
    yield { type: 'result', value: { payload: asTrello(board) } }
  }
  const source = lines()
  return new Response(
    new ReadableStream<Uint8Array>({
      async pull(controller) {
        const { value, done } = await source.next()
        if (done || signal?.aborted) controller.close()
        else controller.enqueue(encoder.encode(`${JSON.stringify(value)}\n`))
      },
    }),
    { headers: { 'content-type': 'application/x-ndjson' } },
  )
}
