import {
  NPM_PACKAGE,
  npmVersion,
} from '../../src/lib/workspace/install-commands'

/**
 * The manifest of the npm package "steerloom": the built app and what npm
 * needs to put its command on the PATH. It names no dependencies, so
 * installing it downloads nothing else, and no scripts, so installing it runs
 * nothing. A guard test (server/local/safety-rules.test.ts) keeps it so.
 */
export function packageManifest(version: string) {
  return {
    name: NPM_PACKAGE,
    version: npmVersion(version),
    // The two lines npm's search goes by. The page itself is LOCAL-SETUP.md.
    description:
      'Reads your team’s Jira, Trello or Azure DevOps (Preview) board and tells you what to raise today, what is stuck and when work will likely be done. Free, open source, on your own computer.',
    keywords: [
      'jira',
      'trello',
      'azure-devops',
      'kanban',
      'scrum',
      'flow-metrics',
      'cycle-time',
      'forecast',
      'monte-carlo',
    ],
    license: 'MIT',
    homepage: 'https://steerloom.app',
    repository: {
      type: 'git',
      url: 'git+https://github.com/Marto-Aleks/steerloom.git',
    },
    type: 'module',
    // The command npm puts on the PATH runs server.mjs with Node.js.
    bin: { [NPM_PACKAGE]: 'server.mjs' },
    engines: { node: '>=22' },
  }
}
