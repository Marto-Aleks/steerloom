import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { flowMessage } from '../../../lib/briefing/message'
import { codeReview, computeReport } from '../../../lib/briefing/report'
import { DEMO_FILTERS, demoSnapshot } from '../../../lib/workspace/demo'
import { demoCodeTrail } from '../../../lib/workspace/demo-github'
import { CommandSection } from './CommandSection'

afterEach(cleanup)

const LOCAL = '/?hosted=1&page=local'

it('shows the commands and where to set them up', () => {
  render(<CommandSection localHref={LOCAL} />)
  const section = screen.getByRole('region', {
    name: 'One command. Today’s briefing.',
  })
  expect(
    within(section)
      .getAllByRole('term')
      .map((term) => term.textContent),
  ).toEqual([
    'steerloom boards',
    'steerloom brief "Checkout"',
    'steerloom brief "Checkout" --sprint',
    'steerloom brief "Checkout" --week',
  ])
  expect(
    within(section).getByRole('link', { name: /Set it up on your computer/ }),
  ).toHaveAttribute('href', LOCAL)
})

it('shows only what the command prints, each point cut to its first sentence', () => {
  const { container } = render(<CommandSection localHref={LOCAL} />)
  const shown = [...container.querySelectorAll('.command-window p')]
    .slice(1)
    .map((line) => line.textContent!)

  const snapshot = demoSnapshot('demo-product')
  const { pullRequests, branches } = demoCodeTrail(snapshot)
  const report = computeReport(snapshot, DEMO_FILTERS)
  const review = codeReview(report, pullRequests, branches)
  // As a team of the reader's own would read: without the made-up team's mark.
  const { plain } = flowMessage(
    {
      ...snapshot,
      source: { ...snapshot.source, kind: 'jira-cloud' },
      board: { ...snapshot.board, name: 'Checkout' },
    },
    report,
    review,
  )
  // The words are held, not the numbers and dates of a made-up board.
  const words = (text: string) => text.replace(/\d+(\.\d+)?/g, '#')
  const title = (line: string) => words(line).split(' · ')[0]
  const said = plain.split('\n').filter(Boolean)
  expect(title(shown[0]!)).toBe(title(said[0]!))
  expect(shown.slice(1, 4).map(words)).toEqual(
    said
      .filter((line) => /^\d\. /.test(line))
      .map((line) => `${words(/^\d\. .*?\.(?= )/.exec(line)![0])} …`),
  )
  const until = (line: string) => words(line).split(' finished by ')[0]
  expect(until(shown[4]!)).toBe(
    until(said.find((line) => line.startsWith('Forecast: '))!),
  )
  expect(shown).toHaveLength(5)
})
