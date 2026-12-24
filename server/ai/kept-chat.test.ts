// @vitest-environment node
import { expect, it } from 'vitest'
import type { AiConversationMessage } from '../../src/lib/ai/conversation'
import { KEPT_CHAT_LIFETIME, KEPT_CHAT_SESSIONS, keptChats } from './kept-chat'

const chat = (text: string): AiConversationMessage[] => [
  { role: 'user', content: `Question ${text}` },
  { role: 'assistant', content: `Answer ${text}` },
]

it('keeps one chat per session, for the dashboard it belongs to', () => {
  const chats = keptChats()
  chats.set('session-a', 'board-1', chat('one'))
  chats.set('session-b', 'board-1', chat('two'))
  expect(chats.get('session-a', 'board-1')).toEqual(chat('one'))
  expect(chats.get('session-b', 'board-1')).toEqual(chat('two'))
  // Nobody else's session reads it.
  expect(chats.get('session-c', 'board-1')).toEqual([])
})

it('forgets the chat when another dashboard is opened', () => {
  const chats = keptChats()
  chats.set('session-a', 'board-1', chat('one'))
  expect(chats.get('session-a', 'board-2')).toEqual([])
  // Gone, not waiting for the way back.
  expect(chats.get('session-a', 'board-1')).toEqual([])
  chats.set('session-a', 'board-1', chat('one'))
  chats.set('session-a', 'board-2', chat('two'))
  expect(chats.get('session-a', 'board-2')).toEqual(chat('two'))
  expect(chats.get('session-a', 'board-1')).toEqual([])
})

it('forgets a chat eight hours after its first question', () => {
  let now = 1_000_000
  const chats = keptChats(() => now)
  chats.set('session-a', 'board-1', chat('one'))
  now += KEPT_CHAT_LIFETIME - 60_000
  // A later answer does not start the eight hours again.
  chats.set('session-a', 'board-1', [...chat('one'), ...chat('two')])
  expect(chats.get('session-a', 'board-1')).toHaveLength(4)
  now += 60_000
  expect(chats.get('session-a', 'board-1')).toEqual([])
  // A chat started after that has its own eight hours.
  chats.set('session-a', 'board-1', chat('three'))
  now += KEPT_CHAT_LIFETIME - 1
  expect(chats.get('session-a', 'board-1')).toEqual(chat('three'))
})

it('forgets a cleared chat, and a session that ended', () => {
  const chats = keptChats()
  chats.set('session-a', 'board-1', chat('one'))
  chats.set('session-a', 'board-1', [])
  expect(chats.get('session-a', 'board-1')).toEqual([])
  chats.set('session-a', 'board-1', chat('one'))
  chats.forget('session-a')
  expect(chats.get('session-a', 'board-1')).toEqual([])
})

it('follows the person to the session that replaced theirs', () => {
  const chats = keptChats()
  chats.set('old', 'board-1', chat('one'))
  chats.move('old', 'new')
  expect(chats.get('old', 'board-1')).toEqual([])
  expect(chats.get('new', 'board-1')).toEqual(chat('one'))
  // Nothing to move is nothing done.
  chats.move('nobody', 'new')
  expect(chats.get('new', 'board-1')).toEqual(chat('one'))
})

it('holds a limited number of chats; the oldest goes first', () => {
  const chats = keptChats()
  for (let index = 0; index <= KEPT_CHAT_SESSIONS; index++)
    chats.set(`session-${index}`, 'board-1', chat(String(index)))
  expect(chats.get('session-0', 'board-1')).toEqual([])
  expect(chats.get('session-1', 'board-1')).toEqual(chat('1'))
  expect(chats.get(`session-${KEPT_CHAT_SESSIONS}`, 'board-1')).toEqual(
    chat(String(KEPT_CHAT_SESSIONS)),
  )
})
