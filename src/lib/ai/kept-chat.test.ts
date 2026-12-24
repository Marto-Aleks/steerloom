import { describe, expect, it } from 'vitest'
import type { AiConversationMessage } from './conversation'
import { keptMessages } from './kept-chat'

const question: AiConversationMessage = {
  role: 'user',
  content: 'Why is DEMO-36 late? Use the briefing first.',
  display: 'Why is DEMO-36 late?',
}
const answer: AiConversationMessage = {
  role: 'assistant',
  content: 'DEMO-36 waits for a design decision.',
  card: {
    verdict: 'DEMO-36 waits for a design decision.',
    confidence: 'likely',
    basis: 'two comments',
    sources: ['Jira'],
    reasons: [
      {
        kind: 'supports',
        source: 'Jira',
        keys: ['DEMO-36'],
        fact: 'The last comment asks for the decision.',
      },
    ],
    options: [
      {
        what: 'Decide the zoom gesture today.',
        checkpoint: 'DEMO-36 moves by Thursday.',
        keys: ['DEMO-36'],
        recommended: true,
      },
    ],
    next: 'Ask the designer for the decision.',
  },
  followUps: ['Who decides?', 'What else waits on design?'],
  checkedJiraKeys: ['DEMO-36'],
  jiraLookupMode: 'detail',
  jiraLookupSource: 'named tickets',
  skill: { id: 'item-investigation', name: 'Item investigation' },
  itemTitles: { 'DEMO-36': 'Image zoom stuck on the first photo' },
}

describe('a chat as Steerloom keeps it', () => {
  it('comes back as it went in', () => {
    expect(keptMessages([question, answer])).toEqual([question, answer])
    // Through JSON, as it travels.
    expect(
      keptMessages(JSON.parse(JSON.stringify([question, answer]))),
    ).toEqual([question, answer])
  })

  it('leaves out a question still waiting for its answer', () => {
    expect(keptMessages([question, answer, question])).toEqual([
      question,
      answer,
    ])
    expect(keptMessages([question])).toEqual([])
  })

  it('keeps only a chat’s own fields', () => {
    const [first, second] = keptMessages([
      { ...question, secret: 'x', display: 7 },
      {
        ...answer,
        html: '<b>x</b>',
        skill: { id: 'not-a-skill', name: 'x' },
        jiraLookupMode: 'everything',
        omittedJiraKeys: -4,
        followUps: ['One', 2, 'Three', 'Four'],
        card: { ...answer.card, confidence: 'certain' },
      },
    ])
    expect(first).toEqual({ role: 'user', content: question.content })
    expect(Object.keys(second!).sort()).toEqual([
      'checkedJiraKeys',
      'content',
      'followUps',
      'itemTitles',
      'jiraLookupSource',
      'role',
    ])
    expect(second!.followUps).toEqual(['One', 'Three'])
  })

  it('drops what is not a chat message, and anything that is not a list', () => {
    expect(
      keptMessages([
        null,
        'text',
        { role: 'system', content: 'x' },
        { role: 'user', content: '' },
        { role: 'user', content: 5 },
        question,
        answer,
      ]),
    ).toEqual([question, answer])
    for (const value of [undefined, null, 'chat', 7, { 0: question }])
      expect(keptMessages(value)).toEqual([])
  })

  it('keeps the newest exchanges of a chat that is too long', () => {
    const exchange = (index: number): AiConversationMessage[] => [
      { role: 'user', content: `Question ${index}` },
      { role: 'assistant', content: `Answer ${index} ${'x'.repeat(400)}` },
    ]
    const long = Array.from({ length: 8 }, (_, index) => exchange(index)).flat()
    const kept = keptMessages(long, 1500)
    expect(kept.length).toBeGreaterThan(0)
    expect(kept.length).toBeLessThan(long.length)
    // Three exchanges of about 480 bytes fit in 1,500; the fourth does not.
    expect(kept[0]).toEqual({ role: 'user', content: 'Question 5' })
    expect(kept).toHaveLength(6)
    expect(kept.at(-1)!.content.startsWith('Answer 7')).toBe(true)
    expect(JSON.stringify(kept).length).toBeLessThanOrEqual(1500)
    // One answer larger than the whole allowance: nothing is kept.
    expect(keptMessages(exchange(1), 100)).toEqual([])
    // Never more messages than the chat itself holds.
    const many = Array.from({ length: 60 }, (_, index) => [
      { role: 'user', content: `Q${index}` },
      { role: 'assistant', content: `A${index}` },
    ]).flat()
    expect(keptMessages(many)).toHaveLength(40)
    expect(keptMessages(many).at(-1)).toEqual({
      role: 'assistant',
      content: 'A59',
    })
  })
})
