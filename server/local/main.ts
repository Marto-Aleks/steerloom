/*
 * Steerloom on your own computer, without Vite: the same local workspace
 * and AI handlers the development server uses, plus the built app.
 * The launcher or `node server.mjs` inside the install folder starts its
 * supervisor (entry.ts), which runs this; workspace data stays in .flowlens/
 * beside it.
 *
 *   --open   open the app in a browser window once the server is ready
 *
 * Starting it twice is harmless: the second start sees Steerloom already
 * running, opens the window and exits.
 */
import { createServer } from 'node:http'
import { existsSync, rmSync, writeFileSync } from 'node:fs'
import { userInfo } from 'node:os'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createWorkspaceServices } from '../workspace/vite-plugin'
import { createAiHandler } from '../ai/vite-plugin'
import { localEnvironment } from '../http/local-env'
import { localApp, type Handler } from './app'
import { stampLines } from './log'
import { pagePolicy, policyLines, policyRule, readPolicy } from './policy'
import { staticFiles } from './static'
import { systemProxyLookupEnabled, systemProxySettings } from './system-proxy'
import { trustSystemCertificates } from './system-certificates'
import { testReleases, updateCheckEnabled, updateChecker } from './update-check'
import { READY_MESSAGE, supervised } from './supervisor'
import { outbound, setOutboundRule } from '../http/outbound'
import { RELEASE } from '../http/release'
import { keepServing } from '../http/keep-serving'
import { openApp, showMessage, startPage } from './open-window'
import { currentCode, issueCode, useCode } from './start-code'
import { appLayout } from './home'

// Every line in the log starts with the time (log.ts).
stampLines()
const here = dirname(fileURLToPath(import.meta.url))
// Installed with npm, settings and data live in the person's home folder
// and npm updates the program (home.ts); entry.ts has moved there already.
const layout = appLayout(here)
// Company networks that inspect HTTPS: trust what the computer trusts.
trustSystemCertificates()
const env = localEnvironment()
const port = Number(env.STEERLOOM_PORT || 5173)
if (!Number.isInteger(port) || port < 1 || port > 65535)
  throw new Error('STEERLOOM_PORT must be 1–65535.')
const url = `http://127.0.0.1:${port}/`
const shouldOpen = process.argv.includes('--open')

// The policy file, if an administrator placed one (policy.ts). Read first and
// once: it limits every request that leaves, and can stop the proxy lookup
// below. Without a file nothing here changes anything.
const policy = readPolicy()
setOutboundRule(policyRule(policy))
if (policy.state !== 'none') {
  console.info(`Policy file in force: ${policy.file}`)
  if (policy.problem)
    console.warn(
      `The policy file could not be used. ${policy.problem} Until it is corrected, Steerloom AI and the update check stay off.`,
    )
  for (const line of policyLines(policy)) console.info(`  ${line}`)
}

// Started from the app icon there is no terminal environment: use the
// computer's own proxy settings when neither the environment nor .env.local
// names one, so sites outside the company network stay reachable. Its
// exceptions come too, so company sites are reached directly, as the browser
// does. A NO_PROXY in .env.local counts like one from the terminal.
if (env.NO_PROXY && !process.env.NO_PROXY) process.env.NO_PROXY = env.NO_PROXY
if (!env.HTTPS_PROXY && !env.HTTP_PROXY) {
  // STEERLOOM_SYSTEM_PROXY=off, or the policy file: no program is started
  // to read them.
  const lookup =
    policy.systemProxyLookup &&
    systemProxyLookupEnabled(env.STEERLOOM_SYSTEM_PROXY)
  if (!lookup)
    console.info(
      policy.systemProxyLookup
        ? 'Not reading the computer’s proxy settings (STEERLOOM_SYSTEM_PROXY=off).'
        : 'Not reading the computer’s proxy settings (policy file).',
    )
  const { proxy, bypass } = systemProxySettings(process.platform, {
    enabled: lookup,
  })
  if (proxy) {
    process.env.HTTPS_PROXY = proxy
    process.env.HTTP_PROXY = proxy
    if (bypass && !process.env.NO_PROXY && !process.env.no_proxy)
      process.env.NO_PROXY = bypass
    console.info(`Using the system proxy ${proxy}`)
  }
}

/*
 * The start link: a code written where only this computer user can read it
 * (start-code.ts). Starting Steerloom writes a fresh code and opens the
 * automatic session with it, so the person never meets a sign-in page on
 * their own computer. Other programs and other computer users cannot read the
 * file, so they get no session. A code works once, for two minutes.
 */
const dataDir =
  env.FLOWLENS_WORKSPACE_DIR || resolve(process.cwd(), '.flowlens')
const startFile = resolve(dataDir, 'start.key')
const startPageFile = resolve(dataDir, 'start.html')
const stopFile = resolve(dataDir, 'stop.key')
/**
 * Opens Steerloom with its automatic session: a fresh code in a start page in
 * the data folder, which only this computer user can read. The browser is
 * given the page's file address, never the code.
 */
const openSignedIn = () => {
  try {
    const code = issueCode(startFile)
    writeFileSync(startPageFile, startPage(`${url}api/auth/start`, code), {
      mode: 0o600,
    })
    if (openApp(pathToFileURL(startPageFile).href)) return
  } catch {
    // No start page: open the app, which says how to open it again.
  }
  openApp(url)
}
const endStart = () => {
  useCode(startFile)
  rmSync(startPageFile, { force: true })
}
const ownerName = (() => {
  try {
    return userInfo().username
  } catch {
    return 'owner'
  }
})()

const workspace = createWorkspaceServices(
  undefined,
  undefined,
  // Sign-in with Google, where the settings file sets it up and the policy
  // file leaves it on.
  policy.googleSignIn.enabled ? undefined : null,
  undefined,
  {
    secret: () => currentCode(startFile),
    // A used code stops working, and its page goes.
    used: endStart,
    owner: { username: ownerName, workspaceName: 'My workspace' },
    // What the app tells the person to do when no session is open.
    opensWith: layout.packaged ? 'command' : 'icon',
  },
)
const handlers: Handler[] = [
  workspace.handle,
  createAiHandler(
    workspace.jiraConnections,
    workspace.boardReader,
    undefined,
    workspace.aiConfig,
    // The open briefing's chat, kept in memory while Steerloom runs.
    workspace.keptChat,
  ),
]
const dist = [resolve(here, 'dist'), resolve(here, '../dist')].find((path) =>
  existsSync(resolve(path, 'index.html')),
)
if (!dist) throw new Error('The built app (dist/index.html) is missing.')
const files = staticFiles(dist)

// Whether a newer release exists on GitHub (see update-check.ts).
const testRelease = testReleases(env.STEERLOOM_RELEASES_URL)
const updates = updateChecker({
  current: RELEASE.version,
  // STEERLOOM_UPDATE_CHECK=off, or the policy file: no request of
  // Steerloom's own at all.
  enabled: policy.updateCheck && updateCheckEnabled(env.STEERLOOM_UPDATE_CHECK),
  // A test release site on this computer, for trying updates.
  ...(testRelease ? { releases: testRelease } : {}),
})

// Steerloom never updates itself: it downloads no program files and replaces
// none. The update notice shows the command the person runs (update-check.ts).
// The supervisor's channel (supervisor.ts): stop when it goes away, so no
// server is left running without it.
const underSupervisor = supervised()
if (underSupervisor) process.on('disconnect', () => process.exit(0))

const server = createServer(
  { requestTimeout: 0, headersTimeout: 15000, maxHeaderSize: 16384 },
  // Every request passes the entrance check before any route (app.ts).
  localApp({
    port,
    version: RELEASE.version,
    handlers,
    files,
    updates,
    policy: pagePolicy(policy),
    packaged: layout.packaged,
    stopCode: () => currentCode(stopFile),
    stop: () => {
      useCode(stopFile)
      console.info('Steerloom: stopping, as asked.')
      setTimeout(() => {
        server.close()
        process.exit(0)
      }, 200).unref()
    },
  }),
)

async function alreadyRunning(): Promise<boolean> {
  try {
    const response = await outbound('own', `${url}healthz`, {
      signal: AbortSignal.timeout(1500),
    })
    const body = (await response.json()) as { app?: string }
    return body.app === 'steerloom-local'
  } catch {
    return false
  }
}

server.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code !== 'EADDRINUSE') throw error
  void alreadyRunning().then((running) => {
    if (running) {
      console.info(`Steerloom is already running at ${url}`)
      if (shouldOpen) openSignedIn()
      process.exit(0)
    }
    const message = `Port ${port} is used by another program. Close it, or set STEERLOOM_PORT in .env.local (sign-in with Google or Atlassian expects ${port}).`
    console.error(message)
    // Started from the app icon there is no terminal: say it on screen,
    // or the browser quietly shows whatever else answers on that port.
    if (shouldOpen)
      showMessage(message, layout.packaged ? layout.home : dirname(here))
    process.exit(1)
  })
})

server.listen(port, '127.0.0.1', () => {
  // Once running, an unexpected error in one request must not close the
  // app. A failed start (the port in use) still stops, as above.
  keepServing()
  updates.start()
  // No code from an earlier run stays usable.
  endStart()
  console.info(`Steerloom is running at ${url}`)
  // For a copy set up before the npm package, whose supervisor waits for it.
  if (underSupervisor) process.send?.(READY_MESSAGE)
  if (shouldOpen) openSignedIn()
})

for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.on(signal, () => {
    server.close(() => process.exit(0))
    setTimeout(() => process.exit(0), 3000).unref()
  })
