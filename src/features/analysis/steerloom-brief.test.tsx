import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import {
  flowMessage,
  forecastMessage,
  forecastSaid,
  sprintMessage,
} from '../../lib/briefing/message'
import { codeReview, computeReport } from '../../lib/briefing/report'
import { buildSprintBriefing } from '../../lib/statistics/sprint'
import { DEMO_FILTERS, demoSnapshot } from '../../lib/workspace/demo'
import { demoCodeTrail } from '../../lib/workspace/demo-github'
import {
  SCRUM_DEMO_FILTERS,
  scrumDemoSnapshot,
} from '../../lib/workspace/demo-scrum'
import type { FlowBoardSnapshot } from '../../types'
import { FlowAnalysis } from './FlowAnalysis'

/*
 * What "Copy briefing" and "Copy forecast" copy is, word for word, the shared
 * message that `steerloom brief` prints. The command's half of the promise is
 * held by server/briefing/service.test.ts and server/local/brief.test.ts. Both
 * boards are fictional.
 */
vi.mock('../../lib/workspace/local-policy', () => ({
  useLocalPolicy: () => null,
}))
HTMLDialogElement.prototype.showModal = function () {
  this.setAttribute('open', '')
}
HTMLDialogElement.prototype.close = function () {
  this.removeAttribute('open')
}
afterEach(cleanup)

const copied = async (name = 'Copy briefing') => {
  const writeText = vi.fn().mockResolvedValue(undefined)
  Object.assign(navigator, { clipboard: { writeText } })
  fireEvent.click(await screen.findByRole('button', { name }))
  await screen.findByRole('button', { name: 'Copied' })
  return (writeText.mock.calls as [[string]])[0][0]
}
const noTitlesOrNames = (text: string, { issues }: FlowBoardSnapshot) => {
  for (const { title, assignee } of issues) {
    if (title) expect(text).not.toContain(title)
    if (assignee) expect(text).not.toContain(assignee)
  }
}

it('copies the shared message on the flow briefing, code signals included', async () => {
  const snapshot = demoSnapshot('demo-product')
  const { pullRequests, branches } = demoCodeTrail(snapshot)
  render(
    <FlowAnalysis
      snapshot={snapshot}
      filters={DEMO_FILTERS}
      pullRequests={pullRequests}
      branches={branches}
      aiChat={false}
    />,
  )
  const report = computeReport(snapshot, DEMO_FILTERS)
  const review = codeReview(report, pullRequests, branches)
  const page = await copied()
  expect(page).toBe(flowMessage(snapshot, report, review).plain)
  expect(page).toMatch(/to raise today/)
  noTitlesOrNames(page, snapshot)
})

it('copies the shared message of the forecast, for what the card opens with and what is typed', async () => {
  const snapshot = demoSnapshot('demo-product')
  render(
    <FlowAnalysis
      snapshot={snapshot}
      filters={DEMO_FILTERS}
      name="Webshop"
      aiChat={false}
    />,
  )
  const { forecast, loadedAt } = computeReport(snapshot, DEMO_FILTERS)
  if ('unavailable' in forecast) throw new Error(forecast.unavailable)
  const shared = (asked: Parameters<typeof forecastSaid>[1]) =>
    forecastMessage(forecastSaid(forecast, asked), {
      name: 'Webshop',
      madeUp: true,
      readAt: loadedAt,
    }).plain
  expect(await copied('Copy forecast')).toBe(shared({}))
  cleanup()
  render(
    <FlowAnalysis
      snapshot={snapshot}
      filters={DEMO_FILTERS}
      name="Webshop"
      aiChat={false}
    />,
  )
  fireEvent.change(await screen.findByLabelText('How many items'), {
    target: { value: '40' },
  })
  const page = await copied('Copy forecast')
  expect(page).toBe(shared({ items: 40 }))
  expect(page).not.toBe(shared({}))
  noTitlesOrNames(page, snapshot)
})

it('copies the shared message of each tab on a board with a sprint', async () => {
  const snapshot = scrumDemoSnapshot()
  render(
    <FlowAnalysis
      snapshot={snapshot}
      filters={SCRUM_DEMO_FILTERS}
      aiChat={false}
    />,
  )
  const report = computeReport(snapshot, SCRUM_DEMO_FILTERS)
  const sprint = await copied()
  expect(sprint).toBe(
    sprintMessage(snapshot, report, buildSprintBriefing(snapshot))?.plain,
  )
  fireEvent.click(screen.getByText('Flow briefing'))
  const flow = await copied()
  expect(flow).toBe(flowMessage(snapshot, report, undefined).plain)
  expect(flow).not.toBe(sprint)
  noTitlesOrNames(flow + sprint, snapshot)
})
