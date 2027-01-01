import { expect, it } from 'vitest'
import { withoutAnnouncement, withoutFollowUpLine } from './follow-ups'

it('hides the follow-up line while the answer is being written', () => {
  const answer = 'EVAL-101 is quiet rework.'
  expect(
    withoutFollowUpLine(`${answer}\nFollow-ups: Draft a note | What`),
  ).toBe(answer)
  // Half written: the line could still become the follow-ups.
  expect(withoutFollowUpLine(`${answer}\nFoll`)).toBe(answer)
  expect(withoutFollowUpLine(`${answer}\n**Follow-u`)).toBe(answer)
  // Anything else stays.
  expect(withoutFollowUpLine(`${answer}\nFollowing the review`)).toBe(
    `${answer}\nFollowing the review`,
  )
  expect(withoutFollowUpLine(answer)).toBe(answer)
})

it('takes off the line that announces a draft, and nothing else', () => {
  const draft = 'Hi Ben, has Logistics given a date for EVAL-150 yet?'
  for (const line of [
    'Here is a draft to Ben:',
    'Here’s a short message you can send to Ben:',
    "Sure, here's the draft message for Ben Okafor:",
    '**Here is your note to Ben:**',
  ])
    expect(withoutAnnouncement(`${line}\n\n${draft}`)).toBe(draft)
  // Half written, it is hidden; a finished answer keeps its only line.
  expect(withoutAnnouncement('Here is a draft to B', true)).toBe('')
  expect(withoutAnnouncement('Here is a draft to Ben:\n\nHi B', true)).toBe(
    'Hi B',
  )
  for (const other of [
    'Here is a draft to Ben:',
    'Here is what EVAL-102 waits on:\n\n- Logistics',
    'Here is the message that stopped it. Ben wrote it on 31 October.\n\nAsk Ben.',
    `Hi Ben,\n\nhere is a note from QA:\n\n${draft}`,
    draft,
  ])
    expect(withoutAnnouncement(other)).toBe(other)
})
