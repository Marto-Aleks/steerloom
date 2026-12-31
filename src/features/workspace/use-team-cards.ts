import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { dayStart, useToday } from '../../hooks/useToday'
import { messageDay } from '../../lib/briefing/format'
import { stagesChanged } from '../../lib/briefing/stages'
import {
  orderTeams,
  teamsHeadline,
  type Team,
  type TeamCard,
} from '../../lib/briefing/team-order'
import {
  pullRequestsSince,
  type BranchRecord,
  type PullRequestRecord,
} from '../../lib/data-source/github'
import type { ProgressEvent } from '../../lib/progress'
import {
  getBoardSnapshot,
  RequestError,
  STEERLOOM_SILENT,
} from '../../lib/workspace/api'
import { madeUpBoard, madeUpCode } from '../../lib/workspace/made-up-teams'
import type {
  SavedDashboard,
  WorkspaceSession,
} from '../../lib/workspace/model'
import type { FlowBoardSnapshot } from '../../types'
import { githubConnection, readPullRequests } from './use-pull-requests'

/*
 * The cards on the opening screen of Steerloom on a person's own computer.
 *
 * Reading: once per opening of the page, when this screen first shows, every
 * saved board is read, one after the other. After that a board is read only
 * because the person clicked: Read again, Try again, or Workspace when the
 * figures are from an earlier day. Nothing is read because the page comes back
 * into view, and no timer reads anything. What is due follows from the state
 * on every render, and one effect owns the one read under way.
 *
 * Keeping: a card's figures, never the board they came from. All of it goes
 * when the session ends or another person signs in.
 */

/** More boards than this are read only when asked for, one by one. */
const READ_BY_ITSELF = 12
/** A board that takes longer does not hold up the order of the others. */
const SLOW_MS = 20_000
/**
 * Once its board is in, a card waits this long for GitHub, which can take a
 * minute, or be behind a VPN that is off. Then it is made without the pull
 * requests, and made again when they are in.
 */
const GITHUB_MS = 5_000

type Code = { pullRequests: PullRequestRecord[]; branches: BranchRecord[] }

/** The briefing open in the app: its board is in memory, so it is not read again. */
export interface OpenBriefing {
  id: string
  snapshot: FlowBoardSnapshot
  code?: Code
  /** Its pull requests are still being read. */
  waiting?: boolean
}

export interface TeamProblem {
  kind: 'stages' | 'failed'
  /** What went wrong, in one or two sentences. */
  text?: string
  /** The whole connection failed, so its other boards were not asked. */
  whole?: boolean
  /** Asking again can help. */
  retry?: boolean
}

/** One card: its figures, or what stands in the way of them. */
export interface TeamState {
  dashboard: SavedDashboard
  card?: TeamCard
  problem?: TeamProblem
  /** Its board is being read, or waits for its turn. */
  turn?: 'now' | 'next'
}

export interface TeamCards {
  /** In the order to show them. */
  teams: TeamState[]
  /** In the order of need, for what is said about all of them. */
  ranked: Team[]
  /** The first card is the team that needs its lead most. */
  sorted: boolean
  headline: string
  /** The headline speaks of what was read, not of what is being read. */
  ready: boolean
  /** The board being read, for the line under the headline. */
  reading?: { name: string; event?: ProgressEvent; done: number; total: number }
  /** When the oldest of the figures were read, without those made up. */
  readAt?: string
  /** Figures without their pull requests: GitHub is slow, or did not answer. */
  withoutCode?: 'late' | 'failed'
  /** The cards can take their places: the order they stand in is out of date. */
  unsettled: boolean
  settle: () => void
  readAgain: (ids?: string[]) => void
  /** The person came back by a click: figures from an earlier day are read again. */
  visit: () => void
}

interface Kept {
  /** The settings the figures were made with. */
  key: string
  /** Where their pull requests were read; empty without GitHub. */
  github: string
  /** When the figures were read; without any, when it was tried. */
  readAt: string
  card?: TeamCard
  /**
   * GitHub is connected, but its pull requests are missing in it: they were
   * still being read when it was made, or could not be read.
   */
  withoutCode?: 'late' | 'failed'
  /** Why there are no figures, or why they could not be read again. */
  problem?: TeamProblem
  /**
   * Still to do: read the board again, take the copy the server may still have
   * of it, or take it from the open briefing.
   */
  next?: 'read' | 'copy' | 'open'
}

const UNREAD: Kept = { key: '', github: '', readAt: '' }

interface State {
  userId: string
  started: boolean
  /** Beyond the first twelve: read only when asked for. */
  left: string[]
  kept: Record<string, Kept>
  /** The board being read. It keeps its turn, whatever becomes due meanwhile. */
  head?: string
  /** The cards as last put in order. */
  order?: string[]
  /** What is said above them; undefined while there is nothing to say yet. */
  headline?: string
}

const NOTHING: Omit<State, 'userId'> = { started: false, left: [], kept: {} }

/** What a card's figures depend on; a new name changes nothing. */
const settingsOf = ({ connectionId, boardId, filters }: SavedDashboard) =>
  JSON.stringify([connectionId, boardId, filters])

const madeUp = ({ provider }: SavedDashboard) => provider === 'demo'

/** What a host does to all its connections: a refused sign-in is one's own. */
const FOR_THE_HOST = ['unreachable', 'too-many-requests']

const isSilent = (caught: unknown) =>
  caught instanceof RequestError && caught.reason === STEERLOOM_SILENT

/** Why a board could not be read, as said on a person's own computer. */
export const whyUnread = (caught: unknown): string =>
  isSilent(caught)
    ? 'Steerloom has stopped on this computer. Start it again, then try again.'
    : caught instanceof Error
      ? caught.message
      : 'This board could not be read.'

export function useTeamCards({
  session,
  shown,
  open,
}: {
  session: WorkspaceSession | null
  /** The opening screen is what the person sees. */
  shown: boolean
  open?: OpenBriefing
}):
  | (TeamCards & {
      /** A briefing could not be read: its card says why, and does not ask again. */
      notOpened: (id: string, caught: unknown) => void
      /** Its card waits to be read again, so its briefing is read anew too. */
      asked: (id: string) => boolean
      /** Its card was read after the open briefing, or is about to be. */
      newer: (id: string) => boolean
    })
  | undefined {
  // The hosted site keeps its cards: nothing is read there before a click.
  const own = session && !session.workspaceId ? session : undefined
  const userId = own?.user.id ?? ''
  const dashboards = own?.dashboards ?? []
  const github = githubConnection(own?.github)
  const [stored, setState] = useState<State>({ userId, ...NOTHING })
  const [progress, setProgress] = useState<{
    id: string
    event: ProgressEvent
  }>()
  /** The board whose read has taken long by now. */
  const [slowId, setSlowId] = useState<string>()
  const [opened, setOpened] = useState(open)
  const today = useToday()

  let state = stored
  if (state.userId !== userId) state = { userId, ...NOTHING }
  if (shown && own && !state.started)
    state = {
      ...state,
      started: true,
      left: dashboards
        .filter((dashboard) => !madeUp(dashboard))
        .slice(READ_BY_ITSELF)
        .map(({ id }) => id),
    }
  if (opened?.snapshot !== open?.snapshot) {
    setOpened(open)
    const now = Object.entries(state.kept).map(([id, was]): [string, Kept] => [
      id,
      // A briefing that was left before its card was made, or before its pull
      // requests were in, is out of memory.
      was.next === 'open' ||
      (id === opened?.id && !was.next && was.withoutCode === 'late')
        ? { ...was, next: 'copy' }
        : was,
    ])
    if (open)
      now.push([
        open.id,
        { ...(state.kept[open.id] ?? UNREAD), next: 'open' as const },
      ])
    state = { ...state, kept: Object.fromEntries(now) }
  }
  // What is removed from the workspace takes its figures along.
  const saved = new Set(dashboards.map(({ id }) => id))
  if (Object.keys(state.kept).some((id) => !saved.has(id)))
    state = {
      ...state,
      kept: Object.fromEntries(
        Object.entries(state.kept).filter(([id]) => saved.has(id)),
      ),
    }
  const { started, left, kept } = state

  /**
   * The card was made with other settings, or before GitHub was connected,
   * changed or disconnected: its briefing now says something else.
   */
  const changed = (dashboard: SavedDashboard) => {
    const was = kept[dashboard.id]
    return (
      was?.key !== settingsOf(dashboard) ||
      (was.card !== undefined && !madeUp(dashboard) && was.github !== github)
    )
  }
  /** Its card was read again after its open briefing, so it knows more. */
  const readSince = (id: string) => {
    const { card, problem, readAt } = kept[id] ?? UNREAD
    return (
      // That its stages have changed by now is something newer too.
      (card !== undefined || problem?.kind === 'stages') &&
      open?.id === id &&
      Date.parse(readAt) > Date.parse(open.snapshot.loadedAt)
    )
  }
  /** The open briefing has the board, or now the pull requests, it needs. */
  const covered = (dashboard: SavedDashboard) => {
    const { next, withoutCode } = kept[dashboard.id] ?? UNREAD
    return (
      open?.id === dashboard.id &&
      (next === 'open' ||
        (!readSince(dashboard.id) &&
          ((!next && changed(dashboard)) ||
            (next !== 'read' && withoutCode === 'late' && !open.waiting))))
    )
  }
  const due = (dashboard: SavedDashboard) => {
    const { id } = dashboard
    const next = kept[id]?.next
    return (
      started &&
      !covered(dashboard) &&
      (next === 'read' ||
        next === 'copy' ||
        (changed(dashboard) && (id in kept || !left.includes(id))))
    )
  }

  const places = new Map(state.order?.map((id, index) => [id, index]))
  const place = ({ id }: SavedDashboard) => places.get(id) ?? places.size
  const inOrder = [...dashboards].sort((a, b) => place(a) - place(b))
  const queue = inOrder.filter((each) => !madeUp(each) && due(each))
  // A long read is not stopped and started anew because a card changed places
  // or another one was asked for.
  const head = queue.find(({ id }) => id === state.head) ?? queue[0]
  if (head?.id !== state.head) state = { ...state, head: head?.id }
  // What needs no reading: a made-up team, or the board of the open briefing.
  const cover =
    inOrder.find((each) => madeUp(each) && due(each)) ??
    (shown ? inOrder.find(covered) : undefined)

  const ranked = orderTeams(
    inOrder.map((dashboard): Team => {
      const { card, problem, withoutCode, readAt } =
        kept[dashboard.id] ?? UNREAD
      const again = due(dashboard) || covered(dashboard)
      return {
        id: dashboard.id,
        name: dashboard.name,
        madeUp: madeUp(dashboard),
        ...(card
          ? {
              card,
              ...(problem && !again ? { old: true as const } : {}),
              ...(github && withoutCode ? { partly: true as const } : {}),
              ...(Date.parse(readAt) < today
                ? { day: messageDay(new Date(readAt), true) }
                : {}),
            }
          : { missing: problem?.kind ?? 'unread' }),
      }
    }),
  )
  // The others need not wait for it, once there is a team to speak of.
  const slow = slowId === head?.id && Boolean(ranked[0]?.card)
  const ready = started && !cover && (!head || slow)
  // Half of the boards make no new headline. The old one stands while they are
  // read again, but not to name a team that is fine by now, or to say that no
  // board could be read while one is.
  const says = teamsHeadline(ranked)
  const headline =
    ready || (says === state.headline && ranked[0]?.card) ? says : undefined
  if (headline !== state.headline) state = { ...state, headline }
  if (state !== stored) setState(state)

  /** Each project is a connection of its own, often to the same Jira. */
  const hostOf = ({ connectionId, provider }: SavedDashboard) =>
    provider === 'trello'
      ? provider
      : (own?.connections.find(({ id }) => id === connectionId)?.site ??
        connectionId)

  const keep = (changes: Record<string, Kept>) =>
    setState((now) =>
      now.userId === userId
        ? { ...now, kept: { ...now.kept, ...changes } }
        : now,
    )
  /** Turns a board into its card, or says why it cannot. */
  const finish = async (
    dashboard: SavedDashboard,
    snapshot: FlowBoardSnapshot,
    /**
     * Its pull requests, asked for when the card is made: the answer that
     * comes a moment before must not be missed.
     */
    codeNow: () => Code | 'late' | undefined,
    signal: AbortSignal,
  ) => {
    let result: Pick<Kept, 'card' | 'withoutCode' | 'problem'>
    try {
      const { teamCard } = await import('../../lib/briefing/team-card')
      if (signal.aborted) return
      const answer = codeNow()
      const code = answer === 'late' ? undefined : answer
      result = stagesChanged(snapshot, dashboard.filters)
        ? { problem: { kind: 'stages' } }
        : {
            card: teamCard(snapshot, dashboard.filters, code),
            ...(!code && !madeUp(dashboard) && github
              ? { withoutCode: answer === 'late' ? answer : 'failed' }
              : {}),
          }
    } catch {
      result = {
        problem: {
          kind: 'failed',
          text: 'Its figures could not be calculated. Open the briefing to see more.',
        },
      }
    }
    if (!signal.aborted)
      keep({
        [dashboard.id]: {
          key: settingsOf(dashboard),
          github,
          readAt: snapshot.loadedAt,
          ...result,
        },
      })
  }

  // Pull requests: once for all the boards in the queue, for the longest
  // period any briefing covers. The first card waits a moment for them.
  const pullRequests = useRef<{
    key: string
    controller: AbortController
    code: Promise<Code | undefined>
    /** What came of it: the pull requests, or none when it failed. */
    answered?: { code?: Code }
    /** A card has waited for them in vain; the next one does not. */
    late?: true
  }>(undefined)
  const readCode = () => {
    if (!github) return undefined
    if (pullRequests.current?.key !== github) {
      pullRequests.current?.controller.abort()
      const controller = new AbortController()
      const longest = Math.max(
        ...dashboards.map(({ filters }) => filters.windowDays ?? 0),
      )
      const request: NonNullable<typeof pullRequests.current> = {
        key: github,
        controller,
        code: readPullRequests(
          github,
          pullRequestsSince(new Date().toISOString(), longest),
          controller.signal,
        ).catch(() => undefined),
      }
      void request.code.then((code) => {
        request.answered = { code }
        if (pullRequests.current === request) cameIn(github, code)
      })
      pullRequests.current = request
    }
    return pullRequests.current
  }
  /** The cards that did not wait for GitHub are made again, or say so. */
  const cameIn = (from: string, code: Code | undefined) =>
    setState((now) => ({
      ...now,
      kept: Object.fromEntries(
        Object.entries(now.kept).map(([id, was]): [string, Kept] => [
          id,
          was.withoutCode !== 'late' || was.github !== from
            ? was
            : // One that cannot be read now is not asked again for this.
              code && !was.problem
              ? { ...was, next: was.next ?? 'copy' }
              : { ...was, withoutCode: 'failed' },
        ]),
      ),
    }))
  /** Gives GitHub a moment, once for all the cards. */
  const waitForCode = async (
    request: NonNullable<ReturnType<typeof readCode>>,
  ) => {
    if (request.late) return
    let timer: number | undefined
    await Promise.race([
      request.code,
      new Promise<void>((done) => {
        timer = window.setTimeout(done, GITHUB_MS)
      }),
    ])
    window.clearTimeout(timer)
    if (!request.answered) request.late = true
  }
  useEffect(
    () => () => {
      pullRequests.current?.controller.abort()
      pullRequests.current = undefined
    },
    [userId],
  )

  // The one read under way. A board that is removed, set up anew or opened
  // while it is read gives way to the next one that is due.
  const heard = useEffectEvent((id: string, event: ProgressEvent) => {
    // Behind an open briefing nobody sees it, and the page need not redraw.
    if (shown) setProgress({ id, event })
  })
  /** Says why a board could not be read, on its card and on those it speaks for. */
  const refuse = (
    dashboard: SavedDashboard,
    caught: unknown,
    others: SavedDashboard[],
  ) => {
    const reason = caught instanceof RequestError ? caught.reason : undefined
    const silent = isSilent(caught)
    const problem: TeamProblem = {
      kind: 'failed',
      text: whyUnread(caught),
      retry: reason !== 'not-allowed',
      // Every other board of the connection would meet the same, and often
      // every board of the host, so they are not asked; when Steerloom itself
      // is silent, none is.
      ...(reason ? { whole: true } : {}),
    }
    const same = others.filter(
      (other) =>
        !madeUp(other) &&
        (silent ||
          (reason &&
            (other.connectionId === dashboard.connectionId ||
              (FOR_THE_HOST.includes(reason) &&
                hostOf(other) === hostOf(dashboard))))),
    )
    const tried = new Date().toISOString()
    // What GitHub has answered by now does not reach a board that is not read.
    const waits = pullRequests.current && !pullRequests.current.answered
    keep(
      Object.fromEntries(
        [dashboard, ...same].map((each) => {
          const key = settingsOf(each)
          const was = kept[each.id]
          // What was read before still stands, with the time it was read.
          return [
            each.id,
            was?.card && was.key === key
              ? {
                  key,
                  github,
                  readAt: was.readAt,
                  card: was.card,
                  withoutCode:
                    was.withoutCode && !waits ? 'failed' : was.withoutCode,
                  problem,
                }
              : { key, github, readAt: tried, problem },
          ]
        }),
      ),
    )
  }
  const refused = useEffectEvent((dashboard: SavedDashboard, caught: unknown) =>
    refuse(dashboard, caught, queue),
  )
  const read = useEffectEvent(async (signal: AbortSignal) => {
    const dashboard = head!
    const connection = own!.connections.find(
      ({ id }) => id === dashboard.connectionId,
    )
    try {
      if (!connection)
        throw new Error('Reconnect this dashboard’s provider first.')
      const request = readCode()
      const snapshot = await getBoardSnapshot(
        connection,
        dashboard.boardId,
        signal,
        (event) => heard(dashboard.id, event),
        kept[dashboard.id]?.next === 'read',
      )
      if (request) await waitForCode(request)
      await finish(
        dashboard,
        snapshot,
        () => request && (request.answered ? request.answered.code : 'late'),
        signal,
      )
    } catch (caught) {
      if (!signal.aborted) refused(dashboard, caught)
    }
  })
  const headId = head?.id
  const headKey = head && settingsOf(head)
  const headAgain = head && kept[head.id]?.next
  useEffect(() => {
    if (!headId) return
    const controller = new AbortController()
    void read(controller.signal)
    // Not from its progress: what does not answer at all tells of none.
    const timer = window.setTimeout(() => setSlowId(headId), SLOW_MS)
    return () => {
      controller.abort()
      window.clearTimeout(timer)
      setSlowId(undefined)
    }
  }, [userId, github, headId, headKey, headAgain])

  // They were read for the cards alone, and go once the last one is made.
  const awaited = Object.values(kept).some(
    ({ withoutCode }) => withoutCode === 'late',
  )
  useEffect(() => {
    if (headId || awaited) return
    pullRequests.current?.controller.abort()
    pullRequests.current = undefined
  }, [headId, awaited])

  // Made without a read: a made-up team's card takes a moment, so it waits for
  // no real one, and that of the open briefing is made from its board.
  const make = useEffectEvent(async (signal: AbortSignal) => {
    const dashboard = cover!
    if (open && covered(dashboard))
      return finish(
        dashboard,
        open.snapshot,
        () => (open.waiting ? 'late' : open.code),
        signal,
      )
    const board = madeUpBoard(dashboard.boardId)
    await finish(dashboard, board, () => madeUpCode(board), signal)
  })
  const coverId = cover?.id
  const coverKey = cover && settingsOf(cover)
  const coverAgain = cover && kept[cover.id]?.next
  useEffect(() => {
    if (!coverId) return
    const controller = new AbortController()
    void make(controller.signal)
    return () => controller.abort()
  }, [
    userId,
    github,
    coverId,
    coverKey,
    coverAgain,
    open?.snapshot,
    open?.waiting,
  ])

  if (!own) return undefined

  const turn = (dashboard: SavedDashboard): TeamState['turn'] =>
    dashboard === head || dashboard === cover
      ? 'now'
      : due(dashboard)
        ? 'next'
        : undefined
  const teams = inOrder.map((dashboard): TeamState => {
    const { card, problem } = kept[dashboard.id] ?? {}
    return { dashboard, card, problem, turn: turn(dashboard) }
  })
  const ids = ranked.map(({ id }) => id)
  const real = dashboards.filter(
    ({ id, provider }) =>
      provider !== 'demo' && (!left.includes(id) || id in kept),
  )
  const times = teams.flatMap(({ dashboard, card }) =>
    card && !madeUp(dashboard) ? [kept[dashboard.id]!.readAt] : [],
  )
  const missing = teams.flatMap(
    ({ dashboard }) => kept[dashboard.id]?.withoutCode ?? [],
  )
  /** Marks boards to be read again; their figures stay until then. */
  const ask = (which: SavedDashboard[]) => {
    // GitHub is asked again too: perhaps it did not answer the last time. A
    // request under way is not left behind for a second one.
    if (pullRequests.current?.answered) pullRequests.current = undefined
    setState((now) => ({
      ...now,
      kept: {
        ...now.kept,
        ...Object.fromEntries(
          which.map(({ id }) => [
            id,
            { ...(now.kept[id] ?? UNREAD), next: 'read' as const },
          ]),
        ),
      },
    }))
  }
  const readable = dashboards.filter(
    ({ id }) => !left.includes(id) || id in kept,
  )
  return {
    teams,
    ranked,
    sorted: state.order !== undefined,
    headline:
      state.headline ??
      `Reading your ${dashboards.length === 1 ? 'board' : 'boards'}`,
    ready,
    ...(head
      ? {
          reading: {
            name: head.name,
            ...(progress?.id === head.id ? { event: progress.event } : {}),
            done: real.length - queue.length,
            total: real.length,
          },
        }
      : {}),
    ...(times.length ? { readAt: times.sort()[0]! } : {}),
    ...(github && missing.length
      ? { withoutCode: missing.includes('late') ? 'late' : 'failed' }
      : {}),
    unsettled: ready && state.order?.join() !== ids.join(),
    settle: () => setState((now) => ({ ...now, order: ids })),
    readAgain: (which) =>
      ask(which ? dashboards.filter(({ id }) => which.includes(id)) : readable),
    asked: (id) => kept[id]?.next === 'read',
    newer: (id) => {
      const { next } = kept[id] ?? UNREAD
      return next === 'read' || next === 'copy' || readSince(id)
    },
    notOpened: (id, caught) => {
      const dashboard = dashboards.find((each) => each.id === id)
      // Only what would have been read by itself is marked with it.
      if (dashboard)
        refuse(
          dashboard,
          caught,
          dashboards.filter((each) => !madeUp(each)).slice(0, READ_BY_ITSELF),
        )
    },
    visit: () => {
      const today = dayStart()
      const old = readable.filter((dashboard) => {
        const at = covered(dashboard)
          ? open?.snapshot.loadedAt
          : kept[dashboard.id]?.readAt
        return at !== undefined && Date.parse(at) < today
      })
      if (old.length) ask(old)
    },
  }
}
