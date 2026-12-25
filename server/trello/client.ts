import type { Dispatcher } from 'undici'
import { outbound, proxySignInMessage, refusedMessage } from '../http/outbound'
import { proxyAgent } from '../http/proxy-agent'
import {
  failureOfStatus,
  isWebPage,
  outOfService,
  type ConnectionFailure,
} from '../connections/failure'
import { fetchWithRetry } from '../http/fetch-retry'
import type {
  TrelloAction,
  TrelloBoardHistory,
  TrelloCard,
  TrelloList,
} from '../../src/lib/data-source/trello'
import type { ProgressReporter } from '../http/progress'
import {
  BOARD_PROGRESS,
  foundDetail,
} from '../../src/lib/workspace/board-progress'

export interface TrelloAiBoard {
  lists: Array<{ id: string; name: string; closed?: boolean }>
  cards: Array<{
    id: string
    idShort: number
    name: string
    idList: string
    idMembers?: string[]
    dateLastActivity?: string
    due?: string | null
    closed?: boolean
    labels?: Array<{ name?: string; color?: string }>
  }>
  members: Array<{ id: string; fullName?: string; username?: string }>
}

export interface TrelloAiCard {
  name?: string
  desc?: string
  actions?: Array<{
    type?: string
    date?: string
    data?: {
      text?: string
      listBefore?: { name?: string }
      listAfter?: { name?: string }
      old?: { closed?: boolean }
      card?: { closed?: boolean }
      idMember?: string
      member?: { name?: string }
    }
    memberCreator?: { fullName?: string }
  }>
  checklists?: Array<{
    name?: string
    checkItems?: Array<{ name?: string; state?: string }>
  }>
}

export class TrelloError extends Error {
  constructor(
    message: string,
    readonly reason?: ConnectionFailure,
  ) {
    super(message)
  }
}

export class TrelloClient {
  private readonly dispatcher?: Dispatcher
  /** Trello has answered this client: a later silence is about one request. */
  private answered = false
  constructor(
    private readonly apiKey: string,
    private readonly token: string,
    proxyUrl?: string,
    private readonly accessToken?: () => Promise<string>,
  ) {
    if (proxyUrl) {
      try {
        const url = new URL(proxyUrl)
        if (!['http:', 'https:'].includes(url.protocol)) throw new Error()
        this.dispatcher = proxyAgent(proxyUrl)
      } catch {
        throw new Error(
          'The Trello proxy setting is invalid. Set FLOWLENS_TRELLO_PROXY to an HTTP(S) proxy URL or direct, then restart Steerloom.',
        )
      }
    }
  }
  async boards(
    signal?: AbortSignal,
  ): Promise<Array<{ id: string; name: string; shortLink: string }>> {
    const boards = await this.get<
      Array<{ id: string; name: string; shortLink: string }>
    >(
      '/members/me/boards',
      { fields: 'name,shortLink', filter: 'open' },
      signal,
    )
    return boards.map(({ id, name, shortLink }) => ({ id, name, shortLink }))
  }
  async history(
    boardId: string,
    signal?: AbortSignal,
    onProgress?: ProgressReporter,
  ): Promise<TrelloBoardHistory> {
    if (!/^[a-f0-9]{24}$/.test(boardId))
      throw new Error('Invalid Trello board.')
    onProgress?.(BOARD_PROGRESS.board)
    const [board, lists, cards, members] = await Promise.all([
      this.get<{ id: string; name: string; shortLink: string }>(
        `/boards/${boardId}`,
        { fields: 'name' },
        signal,
      ),
      this.get<TrelloList[]>(
        `/boards/${boardId}/lists/all`,
        { fields: 'name,pos' },
        signal,
      ),
      this.get<TrelloCard[]>(
        `/boards/${boardId}/cards/all`,
        { fields: 'idShort,idList,closed,shortUrl,name,idMembers' },
        signal,
      ),
      this.get<Array<{ id: string; fullName?: string; username?: string }>>(
        `/boards/${boardId}/members`,
        { fields: 'fullName,username' },
        signal,
      ),
    ])
    if (cards.length > 5000)
      throw new Error(
        'This preview supports boards with up to 5,000 cards. Choose a smaller board.',
      )
    onProgress?.({ ...BOARD_PROGRESS.items, detail: foundDetail(cards.length) })
    const actions: TrelloAction[] = []
    let before = ''
    for (let page = 0; page < 25; page++) {
      onProgress?.(
        page
          ? {
              ...BOARD_PROGRESS.history,
              detail: `${actions.length.toLocaleString('en')} changes read`,
            }
          : BOARD_PROGRESS.history,
      )
      const batch = await this.get<TrelloAction[]>(
        `/boards/${boardId}/actions`,
        {
          filter: 'createCard,copyCard,updateCard:idList,updateCard:closed',
          limit: '1000',
          ...(before ? { before } : {}),
        },
        signal,
      )
      actions.push(...batch)
      if (batch.length < 1000) {
        onProgress?.(BOARD_PROGRESS.done)
        return {
          board: { id: board.id, name: board.name },
          lists: lists.map(({ id, name, pos }) => ({ id, name, pos })),
          cards: cards.map(
            ({ id, idShort, idList, closed, shortUrl, name, idMembers }) => ({
              id,
              idShort,
              idList,
              closed,
              shortUrl,
              name,
              idMembers: idMembers ?? [],
            }),
          ),
          members: members.map(({ id, fullName, username }) => ({
            id,
            name: fullName?.trim() || username?.trim() || 'Unknown',
          })),
          actions: actions.map(({ id, type, date, data }) => ({
            id,
            type,
            date,
            data: {
              card: data.card ? { id: data.card.id } : undefined,
              list: data.list ? { id: data.list.id } : undefined,
              listAfter: data.listAfter ? { id: data.listAfter.id } : undefined,
              old: data.old?.idList
                ? { idList: data.old.idList }
                : data.old?.closed === false
                  ? { closed: false }
                  : undefined,
            },
          })),
        }
      }
      const cursor = batch.at(-1)?.id
      if (!cursor || cursor === before)
        throw new Error(
          'Trello history pagination did not advance. Please retry.',
        )
      before = cursor
    }
    throw new Error(
      'The board exceeds the 25,000-event preview limit. No partial metrics were produced.',
    )
  }
  /**
   * The assistant's view of a board, read once per answer: every card with
   * its list, members, labels and last activity, plus the board's lists and
   * members, so searches can be answered without more requests.
   */
  async aiBoard(boardId: string, signal?: AbortSignal): Promise<TrelloAiBoard> {
    if (!/^[a-f0-9]{24}$/.test(boardId))
      throw new Error('Invalid Trello board.')
    const [lists, cards, members] = await Promise.all([
      this.get<TrelloAiBoard['lists']>(
        `/boards/${boardId}/lists/all`,
        { fields: 'name,closed' },
        signal,
      ),
      this.get<TrelloAiBoard['cards']>(
        `/boards/${boardId}/cards/all`,
        {
          fields:
            'idShort,name,idList,idMembers,dateLastActivity,due,closed,labels',
        },
        signal,
      ),
      this.get<TrelloAiBoard['members']>(
        `/boards/${boardId}/members`,
        { fields: 'fullName,username' },
        signal,
      ),
    ])
    if (cards.length > 5000)
      throw new Error(
        'This board has more than 5,000 cards, more than the assistant reads.',
      )
    return { lists, cards, members }
  }

  /** One card in full: description, checklists, comments and moves. */
  async aiCard(cardId: string, signal?: AbortSignal): Promise<TrelloAiCard> {
    if (!/^[a-f0-9]{24}$/.test(cardId)) throw new Error('Invalid Trello card.')
    return this.get<TrelloAiCard>(
      `/cards/${cardId}`,
      {
        fields: 'name,desc',
        actions:
          'commentCard,updateCard:idList,updateCard:closed,addMemberToCard,removeMemberFromCard',
        actions_limit: '60',
        action_fields: 'type,date,data',
        action_memberCreator_fields: 'fullName',
        checklists: 'all',
        checklist_fields: 'name',
      },
      signal,
    )
  }

  private async get<T>(
    path: string,
    params: Record<string, string>,
    signal?: AbortSignal,
  ): Promise<T> {
    const url = new URL(
      `https://${this.accessToken ? 'trello.com' : 'api.trello.com'}/1${path}`,
    )
    Object.entries(params).forEach(([key, value]) =>
      url.searchParams.set(key, value),
    )
    let response
    const combined = signal
      ? AbortSignal.any([signal, AbortSignal.timeout(30_000)])
      : AbortSignal.timeout(30_000)
    const authorization = this.accessToken
      ? `Bearer ${await this.accessToken()}`
      : `OAuth oauth_consumer_key="${this.apiKey}", oauth_token="${this.token}"`
    try {
      response = await fetchWithRetry(
        () =>
          outbound('board', url, {
            method: 'GET',
            // Not followed: it could carry the token to another site.
            redirect: 'manual',
            dispatcher: this.dispatcher,
            headers: {
              Accept: 'application/json',
              Authorization: authorization,
            },
            signal: combined,
          }),
        { signal: combined },
      )
    } catch (error) {
      if (signal?.aborted) throw error
      const refused = refusedMessage(error)
      if (refused) throw new TrelloError(refused, 'not-allowed')
      throw new TrelloError(
        proxySignInMessage(error) ??
          trelloNetworkError(error, Boolean(this.dispatcher), this.answered),
        this.answered ? undefined : 'unreachable',
      )
    }
    const { status } = response
    const known =
      status === 401
        ? 'Trello authorization expired or was revoked. Reconnect Trello.'
        : status === 429
          ? 'Trello rate limit reached. Wait and retry.'
          : outOfService(response, 'Trello')
    // Trello itself says what is wrong in plain text, never with a page.
    const page = !known && isWebPage(response)
    if (page || !response.ok) {
      await response.body?.cancel().catch(() => undefined)
      throw page
        ? new TrelloError(
            'Trello answered with a web page instead of data. Your network may block it.',
            this.answered ? undefined : 'unreachable',
          )
        : new TrelloError(
            known ?? 'Trello could not load this resource. Check board access.',
            failureOfStatus(status, this.answered),
          )
    }
    this.answered = true
    try {
      return (await response.json()) as T
    } catch (error) {
      if (signal?.aborted) throw error
      throw new TrelloError(
        error instanceof SyntaxError
          ? 'Trello sent an answer Steerloom could not read.'
          : trelloNetworkError(error, Boolean(this.dispatcher), true),
      )
    }
  }
}

const STOPPED_HALF_WAY =
  'Trello stopped answering half way. Try again in a few minutes.'

export function trelloNetworkError(
  error: unknown,
  usingProxy: boolean,
  answered = false,
): string {
  const codes = new Set<string>()
  let current = error
  for (
    let depth = 0;
    depth < 5 && current && typeof current === 'object';
    depth++
  ) {
    if ('code' in current && typeof current.code === 'string')
      codes.add(current.code)
    if ('name' in current && typeof current.name === 'string')
      codes.add(current.name)
    current = 'cause' in current ? current.cause : undefined
  }
  const route = usingProxy
    ? 'Trello or the configured proxy hostname'
    : 'api.trello.com'
  if (codes.has('ENOTFOUND') || codes.has('EAI_AGAIN'))
    return `The local server could not resolve ${route}. Check your DNS/network or VPN. If your network requires a proxy, set FLOWLENS_TRELLO_PROXY in .env.local and restart Steerloom. Your token has not been validated.`
  if (codes.has('ECONNREFUSED'))
    return usingProxy
      ? 'The configured Trello proxy refused the connection. Check that the proxy is running and its host/port are correct. Set FLOWLENS_TRELLO_PROXY to use another approved proxy, or direct if your network permits it, then restart Steerloom.'
      : 'The connection to api.trello.com was refused. Check your network or VPN and whether an approved proxy is required.'
  if (
    [
      'TimeoutError',
      'ETIMEDOUT',
      'UND_ERR_CONNECT_TIMEOUT',
      'UND_ERR_HEADERS_TIMEOUT',
      'UND_ERR_BODY_TIMEOUT',
    ].some((code) => codes.has(code))
  )
    return answered
      ? STOPPED_HALF_WAY
      : 'The Trello request timed out. Check your network, VPN, or configured proxy, then retry.'
  if (
    [
      'SELF_SIGNED_CERT_IN_CHAIN',
      'DEPTH_ZERO_SELF_SIGNED_CERT',
      'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
      'CERT_HAS_EXPIRED',
      'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
    ].some((code) => codes.has(code))
  )
    return 'The local server could not verify the TLS certificate for Trello or its proxy. Ask your network administrator for the approved certificate setup; keep TLS verification enabled.'
  return answered
    ? STOPPED_HALF_WAY
    : 'Could not reach Trello. Check your network, VPN, or proxy. FLOWLENS_TRELLO_PROXY can override the installation proxy; restart Steerloom after changing it.'
}
