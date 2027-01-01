import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { parseCommand } from '../../../../server/local/cli'
import { flowMessage } from '../../../lib/briefing/message'
import { codeReview, computeReport } from '../../../lib/briefing/report'
import { DEMO_FILTERS, demoSnapshot } from '../../../lib/workspace/demo'
import { demoCodeTrail } from '../../../lib/workspace/demo-github'
import {
  commandsFor,
  OWN_FOLDER,
  WINDOWS,
} from '../../../lib/workspace/install-commands'
import { CommandSection } from './CommandSection'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const LOCAL = '/?hosted=1&page=local'

it('says what can be added to the command, and where to set it up', () => {
  render(<CommandSection localHref={LOCAL} />)
  const section = within(
    screen.getByRole('region', { name: 'One command. Today’s briefing.' }),
  )
  expect(section.getByText('Add to it:')).toBeInTheDocument()
  const added = section.getAllByRole('term').map((term) => term.textContent!)
  expect(added).toEqual(['--items 40', '--sprint', '--week'])
  // The program knows each of them, after a dashboard's name.
  for (const option of added)
    expect(
      parseCommand(['brief', 'Checkout', ...option.split(' ')]),
    ).toMatchObject({ run: 'brief', name: 'Checkout' })
  expect(
    section.getByRole('link', { name: /Set it up on your computer/ }),
  ).toHaveAttribute('href', LOCAL)
})

it('types the command as it works on the visitor’s own system', () => {
  for (const [userAgent, form] of [
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)', OWN_FOLDER],
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64)', WINDOWS],
  ] as const) {
    vi.stubGlobal('navigator', { userAgent })
    const { container } = render(<CommandSection localHref={LOCAL} />)
    expect(container.querySelector('.command-window code')?.textContent).toBe(
      `${commandsFor(form).brief} "Checkout"`,
    )
    cleanup()
  }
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
