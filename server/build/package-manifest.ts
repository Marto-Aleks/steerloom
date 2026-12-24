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
    description:
      'Steerloom on your own computer: delivery-flow briefings from your boards, read-only.',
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
