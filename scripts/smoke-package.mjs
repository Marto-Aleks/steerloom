/*
 * Starts an installed copy of the Steerloom package for real: the last check
 * before a release, on Windows, macOS and Linux. It reads what the package
 * says about itself, starts it the way a person does, asks it for its
 * version and its pages, tries the requests the entrance check must refuse,
 * and stops it again. It also reads the built program files for what must
 * never be in them, and the log and the data folder for what it left there.
 *
 *   node scripts/smoke-package.mjs <folder of the installed package>
 *
 * The folder is where npm put the package, for example
 * "$(npm root --global)/steerloom" after
 * npm install --global --ignore-scripts ./steerloom.tgz
 *
 * It runs in a folder of its own (STEERLOOM_HOME) on a free port, with the
 * update check off, so it touches no Steerloom the person already has and
 * calls no address outside this computer.
 */
import { spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from 'node:fs'
import { request } from 'node:http'
import { connect, createServer } from 'node:net'
import { networkInterfaces, tmpdir } from 'node:os'
import { extname, join, resolve } from 'node:path'

const folder = process.argv[2] ? resolve(process.argv[2]) : ''
if (!folder || !existsSync(join(folder, 'server.mjs'))) {
  console.error(
    'Give the folder of the installed package, the one with server.mjs in it.',
  )
  process.exit(2)
}

const home = mkdtempSync(join(tmpdir(), 'steerloom-check-'))
let started = false
let step = ''
const ok = (text) => console.info(`ok   ${text}`)
function check(condition, text) {
  if (!condition) throw new Error(text)
}

/** A port nothing listens on, asked from the computer and given back. */
const freePort = () =>
  new Promise((done, fail) => {
    const probe = createServer()
    probe.on('error', fail)
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address()
      probe.close(() => done(port))
    })
  })

const port = await freePort()
const env = {
  ...process.env,
  STEERLOOM_HOME: home,
  STEERLOOM_PORT: String(port),
  STEERLOOM_UPDATE_CHECK: 'off',
}

/** `steerloom <words>`: this Node.js on the package's own server.mjs. */
function steerloom(...words) {
  const result = spawnSync(
    process.execPath,
    [join(folder, 'server.mjs'), ...words],
    { env, encoding: 'utf8', timeout: 60_000 },
  )
  return {
    code: result.status,
    text: `${result.stdout ?? ''}${result.stderr ?? ''}`.trim(),
  }
}

/** One request to the running copy, with exactly the headers given. */
const ask = (path, { method = 'GET', headers = {} } = {}) =>
  new Promise((done, fail) => {
    const sent = request(
      { host: '127.0.0.1', port, path, method, headers, timeout: 5000 },
      (response) => {
        const parts = []
        response.on('data', (part) => parts.push(part))
        response.on('end', () =>
          done({
            status: response.statusCode,
            headers: response.headers,
            text: Buffer.concat(parts).toString('utf8'),
          }),
        )
      },
    )
    sent.on('timeout', () => sent.destroy(new Error('No answer in time.')))
    sent.on('error', fail)
    sent.end()
  })

const wait = (ms) => new Promise((done) => setTimeout(done, ms))
async function until(what, test, tries = 60) {
  for (let attempt = 0; attempt < tries; attempt += 1) {
    if (await test().catch(() => false)) return
    await wait(500)
  }
  throw new Error(`Timed out waiting until ${what}.`)
}

try {
  step = 'what the package says about itself'
  const manifest = JSON.parse(
    readFileSync(join(folder, 'package.json'), 'utf8'),
  )
  check(manifest.name === 'steerloom', 'The package is not "steerloom".')
  for (const key of [
    'dependencies',
    'optionalDependencies',
    'peerDependencies',
    'bundleDependencies',
    'bundledDependencies',
    'scripts',
  ])
    check(!(key in manifest), `The package manifest has "${key}".`)
  check(
    manifest.bin?.steerloom === 'server.mjs',
    'The steerloom command does not run server.mjs.',
  )
  check(
    !existsSync(join(folder, 'node_modules')),
    'The package brings a node_modules folder.',
  )
  ok('no dependencies and no install scripts in the manifest')

  step = 'the files in the package'
  // Nothing a shell, a script host or the system would run, and no program
  // files of another kind: only JavaScript for Node.js and the browser.
  const NOT_SHIPPED = new Set(
    '.sh .bash .zsh .command .ps1 .psm1 .bat .cmd .vbs .vbe .wsf .hta .scpt .applescript .exe .dll .so .dylib .node .msi .jar .py .rb .pl'.split(
      ' ',
    ),
  )
  const files = readdirSync(folder, { recursive: true }).map(String)
  const unwanted = files.filter((file) =>
    NOT_SHIPPED.has(extname(file).toLowerCase()),
  )
  check(!unwanted.length, `Not to be shipped: ${unwanted.join(', ')}`)
  for (const needed of [
    'LICENSE',
    'FONTS-LICENSE.txt',
    'THIRD-PARTY-LICENSES.txt',
    'SOFTWARE-REQUEST.md',
    join('dist', 'index.html'),
  ])
    check(existsSync(join(folder, needed)), `Missing in the package: ${needed}`)
  ok(`${files.length} files, none a script or a program of another kind`)

  step = 'what the program files hold'
  // The built program read as text, libraries included. The source is held
  // to these rules by server/local/safety-rules.test.ts; this looks at what
  // was packed from it.
  const scripts = files.filter((file) => /\.(?:mjs|cjs|js)$/.test(file))
  const server = scripts.filter((file) => !/[\\/]/.test(file))
  check(server.length >= 2, `Expected the program files, found: ${server}`)
  const lines = (file) =>
    readFileSync(join(folder, file), 'utf8')
      .split('\n')
      .map((text, index) => ({ text, where: `${file}:${index + 1}` }))
  const none = (among, pattern, what) => {
    for (const file of among)
      for (const { text, where } of lines(file))
        check(!pattern.test(text), `${what} at ${where}`)
  }
  // Code made from text while it runs, in the program or in the page.
  none(scripts, /\beval\s*\(/, 'eval(')
  none(scripts, /\bnew\s+Function\s*\(/, 'new Function(')
  none(scripts, /\bimportScripts\s*\(/, 'importScripts(')
  // The page: no development-only preview, and nothing compiled at all.
  none(
    scripts.filter((file) => !server.includes(file)),
    /[?&]review=|\bWebAssembly\b/,
    'A preview page or WebAssembly in the app',
  )
  // The program: no second way to run code, and nothing that runs later.
  none(server, /["'`](?:node:)?vm["'`]/, 'The vm module')
  none(server, /\bnew\s+(?:Shared)?Worker\s*\(/, 'A worker')
  none(server, /\bshell\s*:/, 'A shell option')
  none(server, /\b(?:schtasks|launchctl|crontab|systemctl)\b/i, 'A scheduler')
  for (const file of server)
    for (const { text, where } of lines(file)) {
      // One door, on this computer only.
      if (/\.listen\s*\(/.test(text))
        check(text.includes('"127.0.0.1"'), `Listens elsewhere at ${where}`)
      // The bundled HTTP library carries its parser as a WebAssembly module
      // inside the package, and loads it from there. Nothing else may.
      if (/\bWebAssembly\b/.test(text))
        check(
          /new WebAssembly\.Module\((?:requireLlhttp_simdWasm\(\)|llhttpWasmData \|\| requireLlhttpWasm\(\))\)|new WebAssembly\.Instance\(mod,/.test(
            text,
          ),
          `WebAssembly outside the HTTP parser at ${where}`,
        )
    }
  ok(
    `${scripts.length} script files: no eval, no code from text, no worker, no shell, no scheduler; one listener on 127.0.0.1`,
  )

  step = 'steerloom version'
  const version = steerloom('version')
  check(version.code === 0, `It ended with ${version.code}: ${version.text}`)
  check(
    /^\d{4}\.\d{1,2}\.\d{1,2}(?:\.\d+)?$/.test(version.text),
    `Not a version: "${version.text}"`,
  )
  ok(`steerloom version says ${version.text}`)

  step = 'steerloom start'
  const start = steerloom('start', '--no-open')
  check(start.code === 0, `It ended with ${start.code}: ${start.text}`)
  started = true
  check(
    start.text.includes(`http://127.0.0.1:${port}/`),
    `It did not name its address: ${start.text}`,
  )
  await until('Steerloom answers', async () => {
    const health = await ask('/healthz')
    return health.status === 200
  })
  const health = JSON.parse((await ask('/healthz')).text)
  check(
    health.ok === true &&
      health.app === 'steerloom-local' &&
      health.version === version.text,
    `Unexpected answer: ${JSON.stringify(health)}`,
  )
  ok(`started in the background, running ${health.version} on port ${port}`)

  step = 'the app and its files'
  const own = { 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors' }
  const page = await ask('/', {
    headers: { 'sec-fetch-site': 'none', 'sec-fetch-mode': 'navigate' },
  })
  check(page.status === 200, `The app's page answered ${page.status}.`)
  check(
    String(page.headers['content-security-policy']).includes(
      "default-src 'self'",
    ),
    'The page came without its content security policy.',
  )
  const script = /\/assets\/[\w.-]+\.js/.exec(page.text)?.[0]
  check(script, 'The page names no script.')
  for (const path of [
    script,
    '/fonts-license.txt',
    '/third-party-licenses.txt',
  ]) {
    const file = await ask(path, { headers: own })
    check(file.status === 200, `${path} answered ${file.status}.`)
    check(file.text.length > 100, `${path} is nearly empty.`)
  }
  const session = await ask('/api/auth/session', { headers: own })
  check(
    session.status === 200 && session.text === '{"session":null}',
    `Without a start page there should be no session: ${session.status} ${session.text}`,
  )
  ok('serves the app, its script and both licence files to its own page')

  step = 'the entrance check'
  const strangers = [
    [
      'another name for this computer',
      { host: `rebind.example.invalid:${port}` },
    ],
    ['another site as origin', { origin: 'https://other.example.invalid' }],
    [
      'a request made by another site',
      { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'no-cors' },
    ],
  ]
  for (const path of ['/healthz', '/', script, '/api/auth/session'])
    for (const [who, headers] of strangers) {
      const answer = await ask(path, { headers })
      check(
        answer.status === 403,
        `${path} answered ${answer.status} to ${who}; it must refuse.`,
      )
      check(
        !answer.text.includes(version.text),
        `${path} told ${who} the version.`,
      )
    }
  const stop = await ask('/api/local/stop', {
    method: 'POST',
    headers: { 'x-steerloom-stop': 'f'.repeat(64) },
  })
  check(stop.status === 403, `A made-up stop code was answered ${stop.status}.`)
  ok('refuses another host name, another origin and another site’s request')

  step = 'the door to other computers'
  // The addresses other computers would use to reach this one: nothing may
  // answer there on Steerloom's port.
  const outside = Object.values(networkInterfaces())
    .flat()
    .filter((address) => address && !address.internal)
    .filter((address) => address.family === 'IPv4')
    .map((address) => address.address)
  for (const address of outside) {
    const answered = await new Promise((done) => {
      const socket = connect({ host: address, port, timeout: 1500 })
      socket.on('connect', () => {
        socket.destroy()
        done(true)
      })
      for (const event of ['error', 'timeout'])
        socket.on(event, () => {
          socket.destroy()
          done(false)
        })
    })
    check(!answered, `Steerloom answers on ${address}:${port}.`)
  }
  ok(
    outside.length
      ? `not reachable on this computer’s ${outside.length} network address${outside.length === 1 ? '' : 'es'}`
      : 'this computer has no network address to try from outside',
  )

  step = 'steerloom status'
  const status = steerloom('status')
  check(
    status.code === 0 && status.text.includes('is running at'),
    `Unexpected: ${status.text}`,
  )
  check(status.text.includes(home), 'It does not name its data folder.')
  ok('steerloom status finds it')

  step = 'steerloom stop'
  const stopped = steerloom('stop')
  check(
    stopped.code === 0 && stopped.text.includes('Steerloom stopped.'),
    `Unexpected: ${stopped.code} ${stopped.text}`,
  )
  await until('nothing answers on the port', async () => {
    try {
      await ask('/healthz')
      return false
    } catch {
      return true
    }
  })
  started = false
  check(
    steerloom('status').text.includes('is not running'),
    'After stopping, status still finds it.',
  )
  ok('steerloom stop ends it; nothing answers on its port afterwards')

  step = 'what it left behind'
  const log = readFileSync(join(home, 'steerloom.log'), 'utf8')
  check(
    log.includes(`Steerloom is running at http://127.0.0.1:${port}/`),
    'The log does not say it was running.',
  )
  check(!/\[unexpected error\]/.test(log), `The log has an error:\n${log}`)
  const untimed = log
    .split('\n')
    .filter((line) => line && !/^\d{4}-\d\d-\d\dT[\d:.]{12}Z /.test(line))
  check(!untimed.length, `Log lines without the time:\n${untimed.join('\n')}`)
  ok('its log says it ran, with no error, and every line starts with the time')

  // Only the files the software-request page names, and for this computer
  // user only where the system has such rights.
  const KNOWN = new Set([
    '.flowlens',
    'steerloom.log',
    join('.flowlens', 'workspace.json'),
    join('.flowlens', 'credentials.key'),
    join('.flowlens', 'sessions.json'),
    join('.flowlens', 'stop.key'),
  ])
  const left = readdirSync(home, { recursive: true }).map(String)
  const unknown = left.filter((file) => !KNOWN.has(file))
  check(!unknown.length, `Files nobody listed: ${unknown.join(', ')}`)
  if (process.platform !== 'win32')
    for (const file of left) {
      const mode = statSync(join(home, file)).mode & 0o777
      check(
        (mode & 0o077) === 0,
        `${file} is open to other accounts (${mode.toString(8)}).`,
      )
    }
  ok(`left ${left.length} files in its data folder, all known, none shared`)
  console.info(
    `\nThe package starts, answers and stops on ${process.platform}.`,
  )
} catch (error) {
  console.error(`\nFAILED at: ${step}\n${error.message}`)
  try {
    console.error(
      `\n--- steerloom.log ---\n${readFileSync(join(home, 'steerloom.log'), 'utf8')}`,
    )
  } catch {
    console.error('(no log was written)')
  }
  process.exitCode = 1
} finally {
  // Never leave a copy running, whatever happened above.
  if (started) steerloom('stop')
  await wait(500)
  rmSync(home, {
    recursive: true,
    force: true,
    maxRetries: 10,
    retryDelay: 300,
  })
}
