import type { AiConversationMessage } from '../../src/lib/ai/conversation'

/*
 * The chat of the briefing a person has open, kept while Steerloom runs on
 * their own computer, so a reload does not lose it. It lives in this
 * process's memory and nowhere else: this file imports no code, so it can
 * reach no file and no other computer.
 *
 * One chat per session. It is forgotten when the person opens another
 * dashboard, clears the chat or signs out, eight hours after its first
 * question, and when Steerloom stops. The hosted site keeps no chat.
 */

/** A chat is forgotten this long after it began. */
export const KEPT_CHAT_LIFETIME = 8 * 60 * 60 * 1000

/** Sessions with a kept chat at one time; the oldest chat goes first. */
export const KEPT_CHAT_SESSIONS = 20

interface KeptChat {
  dashboard: string
  began: number
  messages: AiConversationMessage[]
}

export interface KeptChats {
  /** The chat of this dashboard. Asking for another dashboard forgets it. */
  get(session: string, dashboard: string): AiConversationMessage[]
  /** The chat as it is now, in place of what was kept. An empty one forgets it. */
  set(
    session: string,
    dashboard: string,
    messages: AiConversationMessage[],
  ): void
  forget(session: string): void
  /** The person's session was replaced by a new one: the chat goes with it. */
  move(from: string, to: string): void
}

export function keptChats(now: () => number = Date.now): KeptChats {
  const held = new Map<string, KeptChat>()
  const forgetOld = () => {
    for (const [session, chat] of held)
      if (now() - chat.began >= KEPT_CHAT_LIFETIME) held.delete(session)
  }
  return {
    get(session, dashboard) {
      forgetOld()
      const chat = held.get(session)
      if (!chat) return []
      if (chat.dashboard === dashboard) return chat.messages
      held.delete(session)
      return []
    },
    set(session, dashboard, messages) {
      forgetOld()
      const known = held.get(session)
      held.delete(session)
      if (!messages.length) return
      if (held.size >= KEPT_CHAT_SESSIONS)
        held.delete(held.keys().next().value!)
      held.set(session, {
        dashboard,
        began: known?.dashboard === dashboard ? known.began : now(),
        messages,
      })
    },
    forget(session) {
      held.delete(session)
    },
    move(from, to) {
      const chat = held.get(from)
      if (!chat || from === to) return
      held.delete(from)
      held.set(to, chat)
    },
  }
}
