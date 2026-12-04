import { expect, it } from 'vitest'
import { withoutFollowUpLine } from './follow-ups'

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
