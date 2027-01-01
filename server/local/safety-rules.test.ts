// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import ts from 'typescript'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createAiHandler } from '../ai/vite-plugin'
import { packageManifest } from '../build/package-manifest'
import {
  BROWSER_ENTRY,
  SERVER_ENTRY,
  callsOf,
  namesFrom,
  nodesOf,
  shippedFiles,
  textsOf,
  type ShippedFile,
} from '../build/shipped-code'
import { storedFields } from '../build/stored-fields'
import { setOutboundRule, type Purpose } from '../http/outbound'
import { createWorkspaceServices } from '../workspace/vite-plugin'
import {
  ACCESS_KEY_FILE,
  ACCESS_KEY_HEADER,
  CHALLENGE_HEADER,
} from './access-key'
import { windowLaunches } from './open-window'
import {
  ACCESS_KEY_USES,
  BROWSER_MODULES,
  BROWSER_STORAGE,
  BUILT_ADDRESSES,
  FILE_WRITERS,
  KEPT_IN_MEMORY,
  LOG_WRITERS,
  OUTBOUND_FILE,
  OUTSIDE_HOSTS,
  OWN_ADDRESS_FILE,
  OWN_HOSTS,
  PROGRAMS,
  PROGRAM_STARTERS,
  SCHEDULERS,
  SECRETS_CHECKED,
  SECRET_FORMS,
  SERVER_MODULES,
  SHELLS,
  STORED_FIELDS,
  STORED_SHAPES,
  TIMERS,
  WAKE_UPS,
} from './reviewed'
import { SECURITY_HEADERS } from './static'
import { regProgram, SCUTIL } from './system-proxy'
import { updateChecker } from './update-check'

/*
 * The safety rules of Steerloom on a person's own computer, held by tests
 * that read the code the package is built from:
 *
 *   1. It starts nothing new.          5. It calls no new address.
 *   2. It runs only what it shipped    6. It sends data only on a deliberate
 *      with.                              act.
 *   3. It leaves nothing that runs     7. It stores no board content.
 *      later.
 *   4. It opens no new door.
 *
 * What is allowed is written down in reviewed.ts. Anything else fails here.
 * The start test of the packed file (scripts/smoke-package.mjs) checks the
 * built package the same way.
 */
const root = process.cwd()
const server = shippedFiles(root, SERVER_ENTRY)
const browser = shippedFiles(root, BROWSER_ENTRY)
const shipped = [
  ...new Map([...server, ...browser].map((file) => [file.path, file])).values(),
]
const file = (path: string): ShippedFile => {
  const found = shipped.find((candidate) => candidate.path === path)
  if (!found) throw new Error(`${path} is not in the package.`)
  return found
}
const paths = (files: ShippedFile[]) => files.map(({ path }) => path).sort()
const sorted = (values: Iterable<string>) => [...values].sort()

/** Identifiers with this name that stand for a value or a type, not a field or an import. */
function mentions(source: ts.SourceFile, name: string): ts.Identifier[] {
  return nodesOf(source).filter((node): node is ts.Identifier => {
    if (!ts.isIdentifier(node) || node.text !== name) return false
    const parent = node.parent
    if (ts.isPropertyAccessExpression(parent) && parent.name === node)
      return false
    if (
      (ts.isPropertyAssignment(parent) ||
        ts.isPropertySignature(parent) ||
        ts.isMethodDeclaration(parent) ||
        ts.isMethodSignature(parent) ||
        ts.isPropertyDeclaration(parent) ||
        ts.isBindingElement(parent)) &&
      parent.name === node
    )
      return false
    return !(ts.isImportSpecifier(parent) || ts.isImportClause(parent))
  })
}

it('reads the package’s code: the server and the app', () => {
  expect(server.length).toBeGreaterThan(60)
  expect(browser.length).toBeGreaterThan(100)
  expect(paths(server)).toContain('server/local/main.ts')
  expect(paths(server)).toContain(OUTBOUND_FILE)
  expect(paths(browser)).toContain('src/App.tsx')
  // The lists themselves, and the tests, are not part of the package.
  expect(paths(shipped)).not.toContain('server/local/reviewed.ts')
  expect(paths(shipped).filter((path) => /\.test\./.test(path))).toEqual([])
})

describe('1. It starts nothing new', () => {
  const starters = Object.keys(PROGRAM_STARTERS).sort()

  it('only the three reviewed files can start a program', () => {
    expect(
      paths(
        shipped.filter((candidate) =>
          candidate.modules.some((module) =>
            /^(?:node:)?child_process$/.test(module),
          ),
        ),
      ),
    ).toEqual(starters)
    for (const path of starters)
      expect(namesFrom(file(path).source, 'node:child_process')).toEqual(
        PROGRAM_STARTERS[path]!.uses,
      )
  })

  it('none of them asks for a shell or names one', () => {
    const shells = new RegExp(`^(?:${SHELLS.join('|')})(?:\\.exe)?$`, 'i')
    for (const path of starters) {
      const { source } = file(path)
      const shellOptions = nodesOf(source).filter(
        (node) =>
          (ts.isPropertyAssignment(node) ||
            ts.isShorthandPropertyAssignment(node)) &&
          node.name.getText(source).replace(/['"]/g, '') === 'shell',
      )
      expect(shellOptions.map((node) => node.getText(source))).toEqual([])
      expect(
        textsOf(source).filter((text) =>
          text
            .split(/[\s/\\]+/)
            .some((word) => shells.test(word.replace(/[^\w.]/g, ''))),
        ),
      ).toEqual([])
    }
  })

  it('starts only programs on the reviewed list', () => {
    const programs: readonly string[] = PROGRAMS
    const name = (path: string) => path.split(/[/\\]/).pop()!
    // The browser window: every way it is opened, on each system.
    const env = {
      ProgramFiles: 'C:\\Program Files',
      'ProgramFiles(x86)': 'C:\\Program Files (x86)',
      LOCALAPPDATA: 'C:\\Users\\someone\\AppData\\Local',
      SystemRoot: 'C:\\Windows',
    }
    for (const platform of ['darwin', 'win32', 'linux'] as const)
      for (const exists of [() => true, () => false])
        for (const launch of windowLaunches('http://127.0.0.1:5173/', {
          platform,
          env,
          exists,
        }))
          expect(programs).toContain(name(launch.file))
    const first = (path: string, call: string) =>
      callsOf(file(path).source, call).map((node) =>
        (node as ts.CallExpression).arguments[0]?.getText(),
      )
    // It is handed the launches above, and nothing else.
    expect(first('server/local/open-window.ts', 'spawn')).toEqual(['file'])
    // The proxy lookup: two fixed programs, each by its full path in the
    // system's own folder, so no file of the same name elsewhere starts.
    expect(first('server/local/system-proxy.ts', 'run')).toEqual([
      'SCUTIL',
      'regProgram()',
    ])
    expect(SCUTIL).toBe('/usr/sbin/scutil')
    expect(regProgram({ SystemRoot: 'C:\\Windows' })).toBe(
      'C:\\Windows\\System32\\reg.exe',
    )
    expect(programs).toContain(name(SCUTIL))
    expect(programs).toContain(name(regProgram({})))
    // The same for the window: full paths, except Linux's xdg-open.
    for (const platform of ['darwin', 'win32'] as const)
      for (const launch of windowLaunches('http://127.0.0.1:5173/', {
        platform,
        env,
        exists: () => false,
      }))
        expect(launch.file).toMatch(/^(?:\/|[A-Z]:\\)/)
    expect(
      callsOf(file('server/local/system-proxy.ts').source, 'execFileSync'),
    ).toEqual([])
    // The supervisor: Node.js itself, the one that is already running.
    expect(first('server/local/supervisor.ts', 'spawn')).toEqual(['execPath'])
    expect(first('server/local/supervisor.ts', 'start')).toEqual([
      'args',
      'execPath',
    ])
    const given = server.flatMap(({ source }) =>
      nodesOf(source)
        .filter(
          (node): node is ts.PropertyAssignment =>
            ts.isPropertyAssignment(node) &&
            node.name.getText(source) === 'execPath',
        )
        .map((node) => node.initializer.getText(source)),
    )
    expect(given.length).toBeGreaterThan(0)
    expect(new Set(given)).toEqual(new Set(['process.execPath']))
  })
})

describe('2. It runs only what it shipped with', () => {
  it('has no eval, no new Function and no code made from text', () => {
    for (const { path, source, computedImports } of shipped) {
      const found = [
        ...callsOf(source, 'eval'),
        ...callsOf(source, 'Function'),
        ...callsOf(source, 'importScripts'),
        // A timer given text runs that text as code.
        ...[
          ...callsOf(source, 'setTimeout'),
          ...callsOf(source, 'setInterval'),
        ].filter((node) => {
          const [first] = (node as ts.CallExpression).arguments
          return first && ts.isStringLiteralLike(first)
        }),
        ...mentions(source, 'WebAssembly'),
      ]
      expect(
        found.map((node) => node.getText(source)),
        path,
      ).toEqual([])
      // import() and require() only of a named file or module.
      expect(computedImports, path).toBe(0)
    }
  })

  it('writes page content only as text', () => {
    const raw = browser.filter(({ source }) =>
      nodesOf(source).some(
        (node) =>
          (ts.isJsxAttribute(node) &&
            node.name.getText(source) === 'dangerouslySetInnerHTML') ||
          (ts.isPropertyAccessExpression(node) &&
            ['innerHTML', 'outerHTML', 'insertAdjacentHTML'].includes(
              node.name.text,
            )) ||
          (ts.isPropertyAccessExpression(node) &&
            node.name.text === 'write' &&
            node.expression.getText(source) === 'document'),
      ),
    )
    // Steerloom's own icon drawing, from its own file.
    expect(paths(raw)).toEqual(['src/components/SpotIcon.tsx'])
  })

  it('imports only reviewed modules, each where it was reviewed', () => {
    for (const { path, modules } of server)
      for (const module of modules) {
        const allowed = SERVER_MODULES[module]
        expect(allowed, `${module} in ${path}`).toBeDefined()
        if (allowed !== 'any')
          expect(allowed, `${module} in ${path}`).toContain(path)
      }
    // No list names a file that no longer uses the module.
    for (const [module, allowed] of Object.entries(SERVER_MODULES))
      if (allowed !== 'any')
        expect(
          paths(
            server.filter((candidate) => candidate.modules.includes(module)),
          ),
          module,
        ).toEqual(sorted(allowed))
    const inBrowser = new Set(
      browser
        .filter(({ path }) => path.startsWith('src/'))
        .flatMap(({ modules }) => modules),
    )
    expect(sorted(inBrowser)).toEqual(sorted(BROWSER_MODULES))
  })

  it('publishes a package with no dependencies and no install scripts', () => {
    const manifest = packageManifest('2026.1.1')
    expect(Object.keys(manifest).sort()).toEqual([
      'bin',
      'description',
      'engines',
      'homepage',
      'keywords',
      'license',
      'name',
      'repository',
      'type',
      'version',
    ])
    expect(manifest.bin).toEqual({ steerloom: 'server.mjs' })
    expect(manifest.license).toBe('MIT')
  })
})

describe('3. It leaves nothing that runs later', () => {
  it('names no scheduler and no start-at-login place', () => {
    for (const { path, source } of shipped) {
      const texts = textsOf(source)
      for (const name of SCHEDULERS)
        expect(
          texts.filter((text) =>
            text.toLowerCase().includes(name.toLowerCase()),
          ),
          `${name} in ${path}`,
        ).toEqual([])
    }
  })

  it('starts its one background process attached to nothing else', () => {
    // `steerloom` starts the supervisor once (detach); nothing registers it
    // to start again, and the server stops when the supervisor goes away.
    const { source } = file('server/local/supervisor.ts')
    expect(callsOf(source, 'spawn')).toHaveLength(1)
    expect(callsOf(source, 'start')).toHaveLength(2)
    const main = file('server/local/main.ts').source
    expect(main.text).toContain("process.on('disconnect'")
  })
})

describe('4. It opens no new door', () => {
  it('listens once, on 127.0.0.1, behind the entrance check', () => {
    const listeners = server.flatMap(({ path, source }) =>
      nodesOf(source)
        .filter(
          (node): node is ts.CallExpression =>
            ts.isCallExpression(node) &&
            ts.isPropertyAccessExpression(node.expression) &&
            node.expression.name.text === 'listen',
        )
        .map((node) => ({
          path,
          host: node.arguments[1]?.getText(source),
        })),
    )
    expect(listeners).toEqual([
      { path: 'server/local/main.ts', host: "'127.0.0.1'" },
    ])
    const created = server.flatMap(({ path, source }) =>
      callsOf(source, 'createServer').map((node) => ({
        path,
        listener: (node as ts.CallExpression).arguments
          .at(-1)
          ?.getText(source)
          .replace(/\(.*$/s, ''),
      })),
    )
    // The listener is the app (app.ts), whose first step is the entrance
    // check; app.test.ts sends a stranger to every route.
    expect(created).toEqual([
      { path: 'server/local/main.ts', listener: 'localApp' },
    ])
    const app = file('server/local/app.ts').source.text
    expect(app.indexOf('refusal(request, options.port)')).toBeGreaterThan(0)
    expect(app.indexOf('refusal(request, options.port)')).toBeLessThan(
      app.indexOf("'/api/"),
    )
  })

  it('lets the access key open the two briefing routes only', () => {
    // app.test.ts tries the key on every other route. Here: nobody else uses
    // anything of it, and the app in the browser knows nothing of it.
    const uses: Record<string, string[]> = {}
    for (const { path, source } of shipped) {
      const names = nodesOf(source)
        .filter(
          (node): node is ts.ImportDeclaration | ts.ExportDeclaration =>
            (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
            node.moduleSpecifier !== undefined &&
            ts.isStringLiteral(node.moduleSpecifier) &&
            /(?:^|\/)access-key$/.test(node.moduleSpecifier.text),
        )
        .flatMap((node) =>
          ts.isImportDeclaration(node)
            ? namesFrom(source, (node.moduleSpecifier as ts.StringLiteral).text)
            : ['export'],
        )
      if (names.length) uses[path] = sorted(new Set(names))
    }
    expect(uses).toEqual(
      Object.fromEntries(
        Object.entries(ACCESS_KEY_USES).map(([path, names]) => [
          path,
          sorted(names),
        ]),
      ),
    )
    const naming = (text: string, files: ShippedFile[]) =>
      paths(
        files.filter(({ source }) =>
          textsOf(source).some((found) =>
            found.toLowerCase().includes(text.toLowerCase()),
          ),
        ),
      )
    for (const header of [ACCESS_KEY_HEADER, CHALLENGE_HEADER])
      expect(naming(header, shipped)).toEqual(['server/local/access-key.ts'])
    expect(naming(ACCESS_KEY_FILE, browser)).toEqual([])
    // Its file has two answers to give, behind one check: the list and one
    // briefing. All it says leaves through `send`, which alone writes to the
    // answer.
    const route = file('server/briefing/route.ts').source
    expect(callsOf(route, 'sameSecret')).toHaveLength(1)
    expect(mentions(route, 'key')).toHaveLength(1)
    expect(
      callsOf(route, 'send')
        .map((node) =>
          (node as ts.CallExpression).arguments.map((argument) =>
            argument.getText(route),
          ),
        )
        .filter(([status]) => status === '200'),
    ).toEqual([
      ['200', '{ dashboards: own ? listBriefings(own) : [] }'],
      ['200', 'await buildDashboardBriefing(own, id, controller.signal)'],
    ])
    expect(
      sorted(
        mentions(route, 'response').map((node) => node.parent.getText(route)),
      ),
    ).toEqual([
      'response.end',
      'response.on',
      'response.setHeader',
      'response.setHeader',
      'response.setHeader',
      'response.statusCode',
      'response.writableEnded',
      'response: ServerResponse',
    ])
    // The key goes from the start of Steerloom to that file and to the proof:
    // not into the log, and not on under another name.
    const main = file('server/local/main.ts').source
    expect(
      sorted(
        mentions(main, 'accessKey').map((node) => node.parent.getText(main)),
      ),
    ).toEqual([
      '() => accessKey',
      "accessKey = ''",
      'accessKey = newAccessKey(accessFile, port)',
      'endAccessKey(accessFile, accessKey)',
      'proofOf(accessKey, port, challenge)',
    ])
    expect(
      callsOf(main, 'briefingRoutes').map((node) => node.getText(main)),
    ).toEqual([expect.stringContaining('key: () => accessKey,')])
  })

  it('checks every key and code in constant time, each where it was reviewed', () => {
    expect(
      paths(
        server.filter(({ source }) => callsOf(source, 'sameSecret').length),
      ),
    ).toEqual(sorted(Object.keys(SECRETS_CHECKED)))
    expect(
      paths(
        server.filter(
          ({ source }) => callsOf(source, 'timingSafeEqual').length,
        ),
      ),
    ).toEqual(['server/http/same-secret.ts', 'server/workspace/store.ts'])
  })

  it('opens no session route for the cookie alone', () => {
    // The browser sends it to every program at 127.0.0.1. One place turns a
    // cookie into a person, and there it needs the page key too.
    const { source } = file('server/workspace/vite-plugin.ts')
    const user = nodesOf(source).filter(
      (node): node is ts.VariableDeclaration =>
        ts.isVariableDeclaration(node) &&
        node.name.getText(source) === 'userId',
    )
    expect(user.map((node) => node.initializer?.getText(source))).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/!keys \|\| keys\.shown\(request, token\)/),
      ]),
    )
    const readers = (name: string) =>
      paths(server.filter(({ source }) => callsOf(source, name).length))
    expect(readers('readSecretCookie')).toEqual([])
    expect(readers('readSecretCookies')).toEqual([
      'server/http/cookies.ts',
      'server/http/pending-authorizations.ts',
      'server/workspace/google.ts',
      'server/workspace/vite-plugin.ts',
    ])
    expect(callsOf(source, 'readSecretCookies')).toHaveLength(1)
  })

  it('takes from the network modules only what cannot listen or connect', () => {
    const names = (module: string) =>
      sorted(new Set(server.flatMap(({ source }) => namesFrom(source, module))))
    expect(namesFrom(file('server/local/main.ts').source, 'node:http')).toEqual(
      ['createServer'],
    )
    // The commands' one question to this computer: see “sends requests
    // through one file only”.
    expect(namesFrom(file(OWN_ADDRESS_FILE).source, 'node:http')).toEqual([
      'request',
    ])
    expect(names('node:net')).toEqual(['BlockList', 'isIP'])
    expect(names('node:dns')).toEqual(['lookup'])
    // The certificates the computer trusts: read and set, nothing opened.
    for (const path of SERVER_MODULES['node:tls'] as string[]) {
      const { source } = file(path)
      expect(
        nodesOf(source)
          .filter(
            (node): node is ts.PropertyAccessExpression =>
              ts.isPropertyAccessExpression(node) &&
              /^tls$/i.test(node.expression.getText(source)),
          )
          .map((node) => node.name.text)
          .filter(
            (name) =>
              !['getCACertificates', 'setDefaultCACertificates'].includes(name),
          ),
        path,
      ).toEqual([])
    }
  })

  it('lets the page talk to its own server only', () => {
    const policy = SECURITY_HEADERS['Content-Security-Policy']!
    const rule = (name: string) =>
      policy
        .split(';')
        .map((part) => part.trim())
        .find((part) => part.startsWith(`${name} `))
    expect(rule('default-src')).toBe("default-src 'self'")
    expect(rule('script-src')).toBe("script-src 'self'")
    expect(rule('connect-src')).toBe("connect-src 'self'")
    expect(rule('form-action')).toBe("form-action 'self'")
    expect(rule('object-src')).toBe("object-src 'none'")
    expect(rule('base-uri')).toBe("base-uri 'none'")
    expect(rule('frame-ancestors')).toBe("frame-ancestors 'none'")
  })
})

describe('5. It calls no new address', () => {
  const ADDRESS = /(?:https?|wss?):\/\/([a-z0-9.-]+|\[[0-9a-f:]+\])/gi
  // A host written by itself, such as 'api.trello.com'.
  const BARE =
    /^(?:[a-z0-9-]+\.)+(?:com|net|org|io|ai|app|dev|co|cloud|info|eu|us|uk|de|invalid|example|test)$/
  const own: readonly string[] = OWN_HOSTS

  it('sends requests through one file only', () => {
    // The request function is imported in the one way out, nowhere else.
    const senders = [
      'fetch',
      'request',
      'stream',
      'pipeline',
      'connect',
      'upgrade',
      'WebSocket',
      'EventSource',
      'Client',
      'Pool',
      '*',
      'default',
    ]
    expect(
      paths(
        server.filter(({ source }) =>
          namesFrom(source, 'undici').some((name) => senders.includes(name)),
        ),
      ),
    ).toEqual([OUTBOUND_FILE])
    expect(namesFrom(file(OUTBOUND_FILE).source, 'undici')).toEqual(['fetch'])
    // And a proxy's agent is made in one file: as the library has it, a proxy
    // that hangs up is asked again without an end (http/proxy-agent.ts).
    expect(
      paths(
        server.filter(({ source }) =>
          namesFrom(source, 'undici').some((name) => /ProxyAgent$/.test(name)),
        ),
      ),
    ).toEqual(['server/http/proxy-agent.ts'])
    // Node's own fetch is used nowhere.
    expect(
      paths(
        server.filter(
          ({ path, source }) =>
            path !== OUTBOUND_FILE &&
            nodesOf(source).some(
              (node) =>
                ts.isIdentifier(node) &&
                node.text === 'fetch' &&
                !ts.isTypeQueryNode(node.parent),
            ),
        ),
      ),
    ).toEqual([])
    // Its request function: one call, to this computer, past any proxy.
    const { source: own } = file(OWN_ADDRESS_FILE)
    const requests = callsOf(own, 'request') as ts.CallExpression[]
    expect(requests).toHaveLength(1)
    const [options] = requests[0]!.arguments
    const given: Record<string, string> = Object.fromEntries(
      (options as ts.ObjectLiteralExpression).properties.map((property) => [
        property.name?.getText(own) ?? '',
        ts.isPropertyAssignment(property)
          ? property.initializer.getText(own)
          : 'given',
      ]),
    )
    expect(given).toMatchObject({ host: "'127.0.0.1'", agent: 'false' })
    // Nothing else that could open a connection.
    for (const { path, source } of server)
      for (const name of ['WebSocket', 'EventSource', 'XMLHttpRequest'])
        expect(mentions(source, name), `${name} in ${path}`).toEqual([])
  })

  it('says what each request is for, and follows no redirect with a secret', () => {
    const calls = server.flatMap(({ path, source }) =>
      callsOf(source, 'outbound').map((node) => {
        const [purpose, , init] = (node as ts.CallExpression).arguments
        const redirect =
          init && ts.isObjectLiteralExpression(init)
            ? init.properties
                .find(
                  (property) =>
                    ts.isPropertyAssignment(property) &&
                    property.name.getText(source) === 'redirect',
                )
                ?.getText(source)
            : undefined
        return { path, purpose: purpose?.getText(source), redirect }
      }),
    )
    expect(calls.length).toBeGreaterThan(8)
    for (const { path, purpose, redirect } of calls) {
      // Written out, so the rule always knows which list applies.
      expect(purpose, path).toMatch(
        /^'(?:ai|board|code|design|account|update)'$/,
      )
      // A key or token goes to the host that was checked, and no further.
      if (/'(?:ai|board|code|design)'/.test(purpose!))
        expect(redirect, `${purpose} in ${path}`).toMatch(
          /^redirect: '(?:error|manual)'$/,
        )
    }
  })

  it('names only hosts on the reviewed list', () => {
    const named = new Map<string, Set<string>>()
    const built = new Set<string>()
    for (const { path, source } of shipped)
      for (const text of textsOf(source)) {
        for (const match of text.matchAll(ADDRESS)) {
          const host = match[1]!.toLowerCase().replace(/\.+$/, '')
          if (host) named.set(host, (named.get(host) ?? new Set()).add(path))
        }
        if (/(?:https?|wss?):\/\/$/i.test(text)) built.add(path)
        if (BARE.test(text.trim()))
          named.set(
            text.trim(),
            (named.get(text.trim()) ?? new Set()).add(path),
          )
      }
    const unknown = [...named]
      .filter(([host]) => !(host in OUTSIDE_HOSTS) && !own.includes(host))
      .map(([host, where]) => `${host} (${[...where].join(', ')})`)
    expect(unknown).toEqual([])
    // No host stays on the list after the code stopped naming it.
    expect(
      Object.keys(OUTSIDE_HOSTS).filter((host) => !named.has(host)),
    ).toEqual([])
    // Addresses put together from parts: each such file was read.
    expect(sorted(built)).toEqual(sorted(Object.keys(BUILT_ADDRESSES)))
  })

  it('lists every host it can send to on the software-request page', () => {
    const page = readFileSync(join(root, 'docs/software-request.md'), 'utf8')
    for (const [host, entry] of Object.entries(OUTSIDE_HOSTS))
      if (entry.use === 'request') {
        expect(page, host).toContain(`\`${host}\``)
        for (const key of entry.policy.split(', '))
          expect(page, `${key} for ${host}`).toContain(`\`${key}\``)
      }
  })
})

describe('6. It sends data only on a deliberate act', () => {
  afterEach(() => {
    setOutboundRule(undefined)
    vi.useRealTimers()
  })

  it('has only the reviewed timers', () => {
    const found: Record<string, { setTimeout?: number; setInterval?: number }> =
      {}
    for (const { path, source } of shipped) {
      const timeouts = callsOf(source, 'setTimeout').length
      const intervals = callsOf(source, 'setInterval').length
      if (timeouts || intervals)
        found[path] = {
          ...(timeouts ? { setTimeout: timeouts } : {}),
          ...(intervals ? { setInterval: intervals } : {}),
        }
      // Other ways to run something later.
      for (const name of ['setImmediate', 'requestIdleCallback'])
        expect(callsOf(source, name), `${name} in ${path}`).toEqual([])
    }
    const reviewed = Object.fromEntries(
      Object.entries(TIMERS).map(([path, { what, ...counts }]) => {
        expect(what.length, path).toBeGreaterThan(10)
        return [path, counts]
      }),
    )
    expect(found).toEqual(reviewed)
    // On the server, one thing repeats: the update check.
    expect(
      paths(
        server.filter(({ source }) => callsOf(source, 'setInterval').length),
      ),
    ).toEqual(['server/local/update-check.ts'])
  })

  it('sends a typed key, token or password on a press only', () => {
    const attribute = (node: ts.JsxAttributes, name: string) =>
      node.properties.find(
        (item): item is ts.JsxAttribute =>
          ts.isJsxAttribute(item) && item.name.getText() === name,
      )
    const names = (node: ts.Node) => {
      const found = new Set<string>()
      const visit = (inner: ts.Node) => {
        if (ts.isIdentifier(inner)) found.add(inner.text)
        ts.forEachChild(inner, visit)
      }
      visit(node)
      return found
    }
    const forms: string[] = []
    for (const { path, source } of browser) {
      const nodes = nodesOf(source)
      // What the password fields hold: value={token}.
      const secrets = new Set<string>()
      for (const node of nodes)
        if (
          ts.isJsxAttributes(node) &&
          attribute(node, 'type')?.initializer?.getText() === '"password"'
        ) {
          const value = attribute(node, 'value')?.initializer
          expect(
            value,
            `a password field without a value in ${path}`,
          ).toBeTruthy()
          for (const name of names(value!)) secrets.add(name)
        }
      if (!secrets.size) continue
      forms.push(path)
      // A function that reads a secret can send it: it counts as one too.
      const isFunction = (node: ts.Node | undefined): boolean =>
        !!node &&
        (ts.isArrowFunction(node) ||
          ts.isFunctionExpression(node) ||
          (ts.isCallExpression(node) && node.arguments.some(isFunction)))
      const reads = (node: ts.Node) =>
        [...names(node)].some((name) => secrets.has(name))
      for (let before = 0; before !== secrets.size; ) {
        before = secrets.size
        for (const node of nodes) {
          if (ts.isFunctionDeclaration(node) && node.name && node.body)
            if (reads(node.body)) secrets.add(node.name.text)
          if (
            ts.isVariableDeclaration(node) &&
            ts.isIdentifier(node.name) &&
            isFunction(node.initializer) &&
            reads(node.initializer!)
          )
            secrets.add(node.name.text)
        }
      }
      // Code that runs by itself, when something changes or time passes.
      for (const name of [
        'useEffect',
        'useLayoutEffect',
        'useInsertionEffect',
        'setTimeout',
        'setInterval',
        'requestAnimationFrame',
        'queueMicrotask',
      ])
        for (const call of callsOf(source, name))
          expect(
            [...names(call)].filter((word) => secrets.has(word)),
            `${name} in ${path}`,
          ).toEqual([])
      // Handlers of anything but a press: typing, pasting, leaving a field.
      for (const node of nodes)
        if (
          ts.isJsxAttribute(node) &&
          /^on[A-Z]/.test(node.name.getText()) &&
          !['onClick', 'onSubmit'].includes(node.name.getText()) &&
          node.initializer
        )
          expect(
            [...names(node.initializer)].filter((word) => secrets.has(word)),
            `${node.name.getText()} in ${path}`,
          ).toEqual([])
    }
    expect(forms.sort()).toEqual(Object.keys(SECRET_FORMS).sort())
  })

  it('starts nothing because the page came back into view', () => {
    const events: readonly string[] = WAKE_UPS.events
    const found: Record<string, string[]> = {}
    for (const { path, source } of browser)
      for (const node of nodesOf(source)) {
        // A handler set by name: window.onfocus = …
        if (ts.isPropertyAccessExpression(node))
          expect(
            events.map((event) => `on${event}`),
            `${node.getText(source)} in ${path}`,
          ).not.toContain(node.name.text)
        if (
          !ts.isCallExpression(node) ||
          !/\baddEventListener$/.test(node.expression.getText(source))
        )
          continue
        const [event] = node.arguments
        // Which event it is can be read here, or nobody could review it.
        expect(event && ts.isStringLiteral(event), path).toBe(true)
        const { text } = event as ts.StringLiteral
        if (events.includes(text)) (found[path] ??= []).push(text)
      }
    expect(found).toEqual(WAKE_UPS.heardIn)
  })

  it('says on the software-request page what opening Steerloom reads', () => {
    const [, most] = /const READ_BY_ITSELF = (\d+)\n/.exec(
      file('src/features/workspace/use-team-cards.ts').source.text,
    )!
    const words: Record<string, string> = {
      10: 'ten',
      12: 'twelve',
      15: 'fifteen',
    }
    const page = readFileSync(join(root, 'docs/software-request.md'), 'utf8')
    const [, note] =
      /- \*\*The saved boards are read when Steerloom opens\.\*\*([^]*?)\n- /.exec(
        page,
      )!
    expect(note!.replace(/\s+/g, ' ')).toContain(`at most ${words[most!]},`)
  })

  it('sends nothing during a day with no one at the page', async () => {
    vi.useFakeTimers()
    const directory = mkdtempSync(join(tmpdir(), 'steerloom-idle-'))
    const sent: Purpose[] = []
    // Every request passes this rule first; refusing keeps the test offline.
    setOutboundRule((purpose) => {
      sent.push(purpose)
      return 'Not during this test.'
    })
    try {
      const workspace = createWorkspaceServices(directory, '', null, null, {
        secret: () => 'a'.repeat(64),
        owner: { username: 'fictional.person', workspaceName: 'Test' },
      })
      createAiHandler(
        workspace.jiraConnections,
        workspace.boardReader,
        undefined,
        workspace.aiConfig,
      )
      const updates = updateChecker({ current: '2026.1.1' })
      updates.start()
      await vi.advanceTimersByTimeAsync(25 * 60 * 60 * 1000)
      expect(sent.length).toBeGreaterThan(20)
      expect(new Set(sent)).toEqual(new Set(['update']))
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })
})

describe('7. It stores no board content', () => {
  it('keeps only the reviewed fields in its files', () => {
    expect(storedFields(root, STORED_SHAPES)).toEqual(sorted(STORED_FIELDS))
  }, 30_000)

  it('writes files only where it was reviewed', () => {
    const writing =
      /^(?:append|write|copy|cp|mkdir|mkdtemp|rename|rm|rmdir|unlink|[fl]?chmod|[fl]?chown|symlink|link|f?truncate|[fl]?utimes|open|createWriteStream|opendir)/
    const found: Record<string, string[]> = {}
    for (const { path, source } of server) {
      const names = [
        ...namesFrom(source, 'node:fs'),
        ...namesFrom(source, 'node:fs/promises'),
      ].filter((name) => writing.test(name) || ['*', 'default'].includes(name))
      if (names.length) found[path] = names.sort()
    }
    expect(found).toEqual(
      Object.fromEntries(
        Object.entries(FILE_WRITERS).map(([path, { uses }]) => [
          path,
          [...uses].sort(),
        ]),
      ),
    )
    // The app in the browser has no file access at all.
    expect(
      paths(
        browser.filter(({ modules }) =>
          modules.some((module) => /^(?:node:)?fs/.test(module)),
        ),
      ),
    ).toEqual([])
  })

  it('writes to the log only where it was reviewed, one text at a time', () => {
    const found: string[] = []
    for (const { path, source } of server) {
      const calls = [
        'log',
        'info',
        'warn',
        'error',
        'debug',
        'trace',
        'dir',
        'table',
      ].flatMap(
        (level) => callsOf(source, `console.${level}`) as ts.CallExpression[],
      )
      if (calls.length) found.push(path)
      // One text, written by the code. An error or a list handed over beside
      // a label is how something read from a board would reach the log.
      for (const call of calls) {
        expect(call.arguments, path).toHaveLength(1)
        // Nor is a key, a code or a password ever in one. An error's code,
        // such as ECONNRESET, is the kind of error; `secret.provider` is the
        // kind of board.
        const names: string[] = []
        const visit = (node: ts.Node) => {
          if (node.getText(source) === 'secret.provider') return
          if (ts.isIdentifier(node)) names.push(node.text)
          ts.forEachChild(node, visit)
        }
        call.arguments.forEach(visit)
        expect(
          names.filter((name) =>
            /key|token|(?<!error)code|secret|password|cookie|credential|proof|challenge/i.test(
              name,
            ),
          ),
          call.getText(source),
        ).toEqual([])
      }
      // And nothing writes past the console, where the time is added.
      expect(
        nodesOf(source).filter(
          (node) =>
            ts.isPropertyAccessExpression(node) &&
            ['stdout', 'stderr'].includes(node.name.text) &&
            ts.isIdentifier(node.expression) &&
            node.expression.text === 'process',
        ),
        path,
      ).toEqual([])
    }
    expect(found.sort()).toEqual(Object.keys(LOG_WRITERS).sort())
  })

  it('holds the chat it keeps in memory only', () => {
    expect(KEPT_IN_MEMORY.what.length).toBeGreaterThan(10)
    // The store imports no code: no file, no network, no other program.
    expect(file(KEPT_IN_MEMORY.store).modules).toEqual([])
    expect(
      nodesOf(file(KEPT_IN_MEMORY.store).source).filter(
        (node) =>
          ts.isIdentifier(node) &&
          ['process', 'globalThis', 'require', 'console'].includes(node.text),
      ),
    ).toEqual([])
    // One file creates it. Of a kept chat, that file can only forget or move
    // one; it never reads one.
    expect(
      paths(server.filter(({ source }) => callsOf(source, 'keptChats').length)),
    ).toEqual([KEPT_IN_MEMORY.createdIn])
    const creator = file(KEPT_IN_MEMORY.createdIn).source
    expect(callsOf(creator, 'keptChats')).toHaveLength(1)
    expect(callsOf(creator, 'chats.get')).toEqual([])
    expect(callsOf(creator, 'chats.set')).toEqual([])
    // One file reads and replaces it, for the page that asks; that file
    // writes no file (see “writes files only where it was reviewed”).
    expect(
      paths(
        server.filter(
          ({ source }) =>
            callsOf(source, 'chats.get').length ||
            callsOf(source, 'chats.set').length,
        ),
      ),
    ).toEqual([KEPT_IN_MEMORY.readIn])
    expect(Object.keys(FILE_WRITERS)).not.toContain(KEPT_IN_MEMORY.readIn)
    // The app holds the chat in the page only: the files that ask for it
    // keep nothing in the browser's storage but the reviewed notes.
    expect(Object.keys(BROWSER_STORAGE)).not.toContain('src/lib/ai/ai-http.ts')
    expect(Object.keys(BROWSER_STORAGE)).not.toContain(
      'src/lib/ai/kept-chat.ts',
    )
  })

  it('keeps only the reviewed notes in the browser’s storage', () => {
    const found: Record<string, string> = {}
    for (const { path, source } of browser) {
      const stores = new Set(
        ['localStorage', 'sessionStorage'].filter(
          (name) =>
            mentions(source, name).length ||
            nodesOf(source).some(
              (node) =>
                ts.isPropertyAccessExpression(node) && node.name.text === name,
            ),
        ),
      )
      if (stores.size) found[path] = [...stores].join(' and ')
      // No other place to keep data, and no cookie written by the page.
      for (const name of ['indexedDB', 'caches', 'cookieStore'])
        expect(mentions(source, name), `${name} in ${path}`).toEqual([])
      expect(
        nodesOf(source).filter(
          (node) =>
            ts.isPropertyAccessExpression(node) &&
            ['cookie', 'serviceWorker', 'sendBeacon'].includes(node.name.text),
        ),
        path,
      ).toEqual([])
    }
    expect(found).toEqual(
      Object.fromEntries(
        Object.entries(BROWSER_STORAGE).map(([path, { where }]) => [
          path,
          where,
        ]),
      ),
    )
  })
})
