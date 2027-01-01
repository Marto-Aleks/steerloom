// @vitest-environment node
import { expect, it, vi } from 'vitest'
import { accountService } from './account-service'

/** A made-up account service, asked on a clock of its own. */
function service(answers: () => boolean | Promise<boolean>) {
  let clock = 0
  const waited: number[] = []
  const asked = vi.fn(async () => answers())
  const accounts = accountService(asked, {
    now: () => clock,
    wait: (ms) => {
      waited.push(ms)
      return Promise.resolve()
    },
  })
  return { accounts, asked, waited, pass: (ms: number) => (clock += ms) }
}

it('says the service answers after one question, and asks again only after some minutes', async () => {
  const { accounts, asked, pass } = service(() => true)
  expect(accounts.last()).toBeUndefined()
  expect(await accounts.state()).toBe('answering')
  pass(4 * 60_000)
  expect(await accounts.state()).toBe('answering')
  expect(asked).toHaveBeenCalledTimes(1)
  pass(2 * 60_000)
  await accounts.state()
  expect(asked).toHaveBeenCalledTimes(2)
})

it('says accounts are paused only when a second question goes unanswered too', async () => {
  const { accounts, asked, waited } = service(() => false)
  expect(await accounts.state()).toBe('paused')
  expect(asked).toHaveBeenCalledTimes(2)
  // Not in the same moment.
  expect(waited).toHaveLength(1)
  expect(waited[0]).toBeGreaterThanOrEqual(500)
  expect(accounts.last()).toBe('paused')
})

it('does not call it paused when one question in two fails', async () => {
  let question = 0
  const { accounts, asked } = service(() => ++question % 2 === 0)
  expect(await accounts.state()).toBe('answering')
  expect(asked).toHaveBeenCalledTimes(2)
})

it('sees within about a minute that the service is back', async () => {
  let there = false
  const { accounts, pass } = service(() => there)
  expect(await accounts.state()).toBe('paused')
  there = true
  pass(30_000)
  expect(await accounts.state()).toBe('paused')
  pass(31_000)
  expect(await accounts.state()).toBe('answering')
})

it('asks a slow service once for everyone who waits', async () => {
  let answer: (there: boolean) => void = () => {}
  const { accounts, asked } = service(
    () => new Promise<boolean>((done) => (answer = done)),
  )
  const visitors = [accounts.state(), accounts.state(), accounts.state()]
  expect(asked).toHaveBeenCalledTimes(1)
  // Telling the last answer is not a question.
  expect(accounts.last()).toBeUndefined()
  answer(true)
  expect(await Promise.all(visitors)).toEqual([
    'answering',
    'answering',
    'answering',
  ])
  expect(asked).toHaveBeenCalledTimes(1)
})
