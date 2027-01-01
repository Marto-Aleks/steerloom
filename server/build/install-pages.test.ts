// @vitest-environment node
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import {
  commandsFor,
  OWN_FOLDER,
  WINDOWS,
} from '../../src/lib/workspace/install-commands'

/*
 * The pages people install from outside the app: the npm page
 * (LOCAL-SETUP.md), the README, the page for an IT department and the two
 * pages for readers without JavaScript. They are written by hand; this holds
 * them to the commands the app and the program show.
 */
const page = (path: string) =>
  readFileSync(join(import.meta.dirname, '../..', path), 'utf8')
    .replaceAll('&amp;', '&')
    .replace(/\s+/g, ' ')
const systems = [commandsFor(OWN_FOLDER), commandsFor(WINDOWS)]

it.each([
  'LOCAL-SETUP.md',
  'README.md',
  'docs/software-request.md',
  'public/about.html',
  'public/llms.txt',
])('%s installs and starts Steerloom as each system needs it', (path) => {
  for (const { install, start } of systems) {
    expect(page(path)).toContain(install)
    expect(page(path)).toContain(start)
  }
})

it.each(['LOCAL-SETUP.md', 'docs/software-request.md'])(
  '%s updates and removes it in the same form',
  (path) => {
    for (const { update, uninstall } of systems) {
      expect(page(path)).toContain(update)
      expect(page(path)).toContain(uninstall)
    }
  },
)

it.each([
  ['LOCAL-SETUP.md', '# Steerloom'],
  ['public/llms.txt', '# Steerloom'],
  ['public/about.html', '<p class="lead">'],
])(
  '%s says first what a briefing tells, what it costs and how to install it',
  (path, start) => {
    const text = page(path)
    const first = text.slice(text.indexOf(start)).slice(0, 1100)
    for (const said of [
      'what to raise today, what is stuck, and when work will likely be done',
      'free and open source',
      'Jira, Trello or Azure DevOps (Preview)',
      systems[0]!.install,
      systems[1]!.install,
    ])
      expect(first).toContain(said)
  },
)
