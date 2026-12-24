#!/usr/bin/env node
/*
 * A read-only look at what Figma's API says about one file's branches.
 *
 *   node figma-check.mjs            asks for the file link and the token
 *   node figma-check.mjs --example  shows a report from made-up data
 *
 * It sends GET requests to api.figma.com only, about ten of them, and
 * changes nothing. The token is typed hidden (or read from FIGMA_TOKEN),
 * goes to api.figma.com alone and is never written anywhere.
 *
 * The report holds field names, counts and masked shapes: every name it
 * read is printed with its letters as "a" and its digits as "0", and no
 * design content, web address, computer name or person is printed. It
 * reads no file, writes no file and starts no other program. Needs Node.js
 * 20 or newer and nothing else. Behind a proxy, set HTTPS_PROXY.
 */
import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { basename } from 'node:path'
import { connect as tlsConnect } from 'node:tls'

const HOST = 'api.figma.com'
const TICKET_KEY = /\b[A-Z][A-Z0-9]{1,9}-\d{1,6}\b/
const STATE_WORDS = /merg|branch|review|approv|archiv|status|state/i
const HISTORY_WORDS = /merg|branch|review|approv|archiv/i
/** How many branches are opened one by one, to keep the requests few. */
const BRANCHES_OPENED = 2

// --- Reading from Figma ---------------------------------------------------

/** A TLS connection to Figma through an HTTP proxy (CONNECT). */
function throughProxy(proxy) {
  return new Promise((resolve, reject) => {
    const headers = { Host: `${HOST}:443` }
    if (proxy.username)
      headers['Proxy-Authorization'] =
        `Basic ${Buffer.from(`${decodeURIComponent(proxy.username)}:${decodeURIComponent(proxy.password)}`).toString('base64')}`
    const connecting = httpRequest({
      host: proxy.hostname,
      port: proxy.port || 80,
      method: 'CONNECT',
      path: `${HOST}:443`,
      headers,
      timeout: 20_000,
    })
    connecting.on('connect', (response, socket) => {
      if (response.statusCode !== 200) {
        socket.destroy()
        reject(new Error(`the proxy answered ${response.statusCode}`))
        return
      }
      const secure = tlsConnect({ socket, servername: HOST }, () =>
        resolve(secure),
      )
      secure.on('error', reject)
    })
    connecting.on('timeout', () => connecting.destroy(new Error('timed out')))
    connecting.on('error', reject)
    connecting.end()
  })
}

function figma(token, proxy) {
  const seenHeaders = new Map()
  let requests = 0
  async function get(path) {
    requests += 1
    const socket = proxy ? await throughProxy(proxy) : undefined
    return new Promise((resolve, reject) => {
      const sending = httpsRequest(
        {
          host: HOST,
          path,
          method: 'GET',
          headers: { Accept: 'application/json', 'X-Figma-Token': token },
          timeout: 30_000,
          ...(socket ? { createConnection: () => socket, agent: false } : {}),
        },
        (response) => {
          for (const [name, value] of Object.entries(response.headers))
            if (name.startsWith('x-figma-') || name === 'retry-after')
              seenHeaders.set(name, plainValue(value))
          const chunks = []
          response.on('data', (chunk) => chunks.push(chunk))
          response.on('end', () => {
            let body
            try {
              body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
            } catch {
              body = undefined
            }
            // A redirect is never followed: it could carry the token on.
            resolve({ status: response.statusCode ?? 0, body })
          })
        },
      )
      sending.on('timeout', () => sending.destroy(new Error('timed out')))
      sending.on('error', reject)
      sending.end()
    })
  }
  return { get, headers: seenHeaders, count: () => requests }
}

// --- Describing without revealing -----------------------------------------

/** A header's value when it is a plain word or number; never an address. */
export function plainValue(value) {
  const text = String(value)
  return /^[A-Za-z0-9_.-]{1,24}$/.test(text) ? text : '(not shown)'
}

/**
 * Why a connection failed, as Node's short code. The full message can name
 * a proxy or a computer, so it is never printed.
 */
export function failureCode(error) {
  const code = error && typeof error === 'object' ? error.code : undefined
  if (typeof code === 'string' && /^[A-Z0-9_]{3,40}$/.test(code)) return code
  const text = error instanceof Error ? error.message : ''
  return /^the proxy answered \d{3}$|^timed out$/.test(text) ? text : 'unknown'
}

/** A name's shape: letters as "a"/"A", digits as "0", the rest as it is. */
export function mask(text) {
  return String(text)
    .slice(0, 48)
    .replace(/\p{L}|\d/gu, (character) =>
      /\d/.test(character) ? '0' : /\p{Lu}/u.test(character) ? 'A' : 'a',
    )
}

function kind(value) {
  if (value === null) return 'null'
  if (Array.isArray(value)) return `list of ${value.length}`
  if (typeof value === 'object')
    return `object {${Object.keys(value).slice(0, 8).sort().join(', ')}}`
  return typeof value
}

/** For a list of objects: each field, its kind, and how many have it. */
export function fields(items) {
  const seen = new Map()
  for (const item of items) {
    if (!item || typeof item !== 'object') continue
    for (const [name, value] of Object.entries(item)) {
      const entry = seen.get(name) ?? { kinds: new Set(), filled: 0 }
      entry.kinds.add(kind(value).replace(/^list of \d+$/, 'list'))
      if (value !== null && value !== '') entry.filled += 1
      seen.set(name, entry)
    }
  }
  return [...seen.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(
      ([name, entry]) =>
        `${name}: ${[...entry.kinds].join(' | ')} (${entry.filled} of ${items.length} filled)`,
    )
}

function topLevel(body) {
  return Object.entries(body ?? {})
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, value]) => {
      if (name === 'document') return 'document: object (not looked into)'
      if (value && typeof value === 'object' && !Array.isArray(value))
        return `${name}: object with ${Object.keys(value).length} entries`
      return `${name}: ${kind(value)}`
    })
}

function daysAgo(iso, now) {
  const time = Date.parse(iso)
  return Number.isNaN(time) ? null : Math.round((now - time) / 86_400_000)
}

function range(numbers) {
  const known = numbers.filter((number) => number !== null)
  if (!known.length) return 'no dates'
  return `${Math.min(...known)} to ${Math.max(...known)} days ago`
}

function stateFields(lines) {
  return lines
    .map((line) => line.split(':')[0])
    .filter((name) => STATE_WORDS.test(name))
}

// --- The report -----------------------------------------------------------

/** Reads the file and returns the report's lines. `get` reads one path. */
export async function report(fileKey, get, now = Date.now()) {
  const out = []
  const say = (line = '') => out.push(line)
  const list = (lines) => {
    for (const line of lines) say(`    ${line}`)
    if (!lines.length) say('    (none)')
  }
  const key = encodeURIComponent(fileKey)

  const me = await get('/v1/me')
  say(`1. Token: ${me.status === 200 ? 'accepted' : `refused (${me.status})`}`)
  if (me.status !== 200) return out

  const file = await get(`/v1/files/${key}?branch_data=true&depth=1`)
  say(
    `2. File: ${file.status === 200 ? 'opened' : `not opened (${file.status})`}`,
  )
  if (file.status !== 200) return out
  say('   Top-level fields:')
  list(topLevel(file.body))

  const branches = Array.isArray(file.body.branches) ? file.body.branches : []
  const branchFields = fields(branches)
  say()
  say(`3. Branches listed: ${branches.length}`)
  say('   Fields on a branch:')
  list(branchFields)
  const named = branches.filter((branch) => typeof branch.name === 'string')
  const keyed = named.filter((branch) => TICKET_KEY.test(branch.name))
  say(`   Names holding a ticket key: ${keyed.length} of ${branches.length}`)
  say('   Name shapes (masked):')
  list(named.slice(0, 6).map((branch) => mask(branch.name)))
  say(
    `   Last changed: ${range(branches.map((branch) => daysAgo(branch.last_modified, now)))}`,
  )

  const meta = await get(`/v1/files/${key}/meta`)
  say()
  say(`4. File details: ${meta.status}`)
  if (meta.status === 200) list(fields([meta.body.file ?? meta.body]))

  const versions = await get(`/v1/files/${key}/versions`)
  const history = Array.isArray(versions.body?.versions)
    ? versions.body.versions
    : []
  say()
  say(
    `5. Version history: ${versions.status}, ${history.length} on the first page`,
  )
  say('   Fields on a version:')
  list(fields(history))
  const labelled = history.filter((version) => version.label)
  const telling = history.filter((version) =>
    HISTORY_WORDS.test(`${version.label ?? ''} ${version.description ?? ''}`),
  )
  say(`   With a label: ${labelled.length}`)
  say(
    `   Mentioning merge, branch, review, approve or archive: ${telling.length}`,
  )
  say('   Label shapes (masked):')
  list(labelled.slice(0, 5).map((version) => mask(version.label)))

  const resources = await get(`/v1/files/${key}/dev_resources`)
  const links = Array.isArray(resources.body?.dev_resources)
    ? resources.body.dev_resources
    : []
  const linkText = (link) => `${link.name ?? ''} ${link.url ?? ''}`
  say()
  say(
    `6. Dev resources (links on designs): ${resources.status}, ${links.length}`,
  )
  say('   Fields on a link:')
  list(fields(links))
  say(
    `   Pointing at Jira: ${links.filter((link) => /jira|atlassian/i.test(link.url ?? '')).length}`,
  )
  say(
    `   Holding a ticket key: ${links.filter((link) => TICKET_KEY.test(linkText(link))).length}`,
  )

  const opened = []
  for (const branch of branches.slice(0, BRANCHES_OPENED)) {
    if (typeof branch.key !== 'string') continue
    const branchKey = encodeURIComponent(branch.key)
    const inside = await get(`/v1/files/${branchKey}?depth=1`)
    const past = await get(`/v1/files/${branchKey}/versions`)
    opened.push({ inside, past })
  }
  say()
  say(`7. Branches opened one by one: ${opened.length}`)
  const branchTop = new Set()
  for (const [index, { inside, past }] of opened.entries()) {
    const own = Array.isArray(past.body?.versions) ? past.body.versions : []
    const extra = topLevel(inside.body).filter(
      (line) => !topLevel(file.body).includes(line),
    )
    for (const line of topLevel(inside.body)) branchTop.add(line)
    say(
      `   Branch ${index + 1}: file ${inside.status}, versions ${past.status} (${own.length}, ${own.filter((version) => version.label).length} labelled)`,
    )
    say('   Fields the main file does not have, or has differently:')
    list(extra)
  }

  const candidates = [
    ...new Set([
      ...stateFields(branchFields),
      ...stateFields([...branchTop]),
      ...stateFields(fields(history)),
    ]),
  ].filter((name) => !['branches', 'mainFileKey'].includes(name))
  say()
  say('Answers')
  say(`  Branches Figma lists: ${branches.length}`)
  say(`  Branch names with a ticket key: ${keyed.length} of ${branches.length}`)
  say(
    `  Fields that could hold a branch's state: ${candidates.length ? candidates.join(', ') : 'none found'}`,
  )
  say(`  History entries that mention a merge or review: ${telling.length}`)
  say(
    `  Links to Jira on the designs: ${links.filter((link) => /jira|atlassian/i.test(link.url ?? '')).length}`,
  )
  return out
}

// --- Made-up data, for --example ------------------------------------------

function exampleGet(path) {
  const day = (days) =>
    new Date(Date.UTC(2026, 0, 31) - days * 86_400_000).toISOString()
  const versions = {
    versions: [
      {
        id: '1',
        created_at: day(2),
        label: null,
        description: null,
        user: { handle: 'x', id: '1', img_url: 'x' },
      },
      {
        id: '2',
        created_at: day(9),
        label: 'Checkout v2',
        description: '',
        user: { handle: 'x', id: '1', img_url: 'x' },
      },
    ],
    pagination: {},
  }
  const body = path.endsWith('/v1/me')
    ? { id: '1', handle: 'x', email: 'x', img_url: 'x' }
    : path.endsWith('/meta')
      ? {
          file: {
            name: 'Shop',
            folder_name: 'Web',
            last_touched_at: day(1),
            editorType: 'figma',
            role: 'viewer',
            link_access: 'org_view',
            url: 'x',
            version: '9',
          },
        }
      : path.endsWith('/versions')
        ? versions
        : path.endsWith('/dev_resources')
          ? {
              dev_resources: [
                {
                  id: '1',
                  name: 'SHOP-12',
                  url: 'https://example.atlassian.net/browse/SHOP-12',
                  file_key: 'k',
                  node_id: '1:2',
                },
              ],
            }
          : path.includes('branch_data')
            ? {
                name: 'Shop',
                role: 'viewer',
                lastModified: day(1),
                editorType: 'figma',
                version: '9',
                document: {},
                components: {},
                styles: {},
                schemaVersion: 0,
                branches: [
                  {
                    key: 'b1',
                    name: 'SHOP-12 new checkout',
                    thumbnail_url: 'x',
                    last_modified: day(3),
                    link_access: 'inherit',
                  },
                  {
                    key: 'b2',
                    name: 'SHOP-31 empty basket',
                    thumbnail_url: 'x',
                    last_modified: day(20),
                    link_access: 'inherit',
                  },
                  {
                    key: 'b3',
                    name: 'Exploration',
                    thumbnail_url: 'x',
                    last_modified: day(64),
                    link_access: 'inherit',
                  },
                ],
              }
            : {
                name: 'SHOP-12 new checkout',
                role: 'viewer',
                lastModified: day(3),
                editorType: 'figma',
                version: '4',
                document: {},
                components: {},
                styles: {},
                schemaVersion: 0,
                mainFileKey: 'k',
              }
  return Promise.resolve({ status: 200, body })
}

// --- Asking and running ---------------------------------------------------

/** The file's key from a Figma link, or the key itself. */
export function fileKeyOf(input) {
  const text = input.trim()
  const link =
    /figma\.com\/(?:file|design|proto|board)\/([A-Za-z0-9]{10,})/.exec(text)
  if (link) return link[1]
  return /^[A-Za-z0-9]{10,}$/.test(text) ? text : null
}

function ask(question, hidden = false) {
  return new Promise((resolve) => {
    const input = process.stdin
    process.stdout.write(question)
    const raw = hidden && input.isTTY
    if (raw) input.setRawMode(true)
    input.resume()
    input.setEncoding('utf8')
    let value = ''
    const done = () => {
      input.off('data', read)
      if (raw) input.setRawMode(false)
      input.pause()
      if (raw) process.stdout.write('\n')
      resolve(value.trim())
    }
    function read(chunk) {
      for (const character of chunk) {
        if (character === '\n' || character === '\r') return done()
        if (character === '\u0003') {
          if (raw) input.setRawMode(false)
          process.exit(130)
        }
        if (character === '\u007f') value = value.slice(0, -1)
        else if (character >= ' ') value += character
      }
    }
    input.on('data', read)
  })
}

async function main() {
  const line = '-'.repeat(60)
  if (process.argv.includes('--example')) {
    console.log('A report from made-up data. Nothing was read from Figma.')
    console.log(line)
    for (const text of await report(
      'example',
      exampleGet,
      Date.UTC(2026, 0, 31),
    ))
      console.log(text)
    console.log(line)
    return
  }
  const fileKey = fileKeyOf(
    process.argv[2] ?? (await ask('Link to the main Figma file: ')),
  )
  if (!fileKey) {
    console.error('That is not a Figma file link.')
    process.exitCode = 1
    return
  }
  const token =
    process.env.FIGMA_TOKEN?.trim() ||
    (await ask('Figma token (hidden while you type or paste): ', true))
  if (!token) {
    console.error('No token given.')
    process.exitCode = 1
    return
  }
  const proxyUrl = process.env.HTTPS_PROXY || process.env.https_proxy
  const client = figma(token, proxyUrl ? new URL(proxyUrl) : undefined)
  console.log(
    `Reading from ${HOST}${proxyUrl ? ' through your proxy' : ''}. Nothing is changed.`,
  )
  try {
    const lines = await report(fileKey, client.get)
    console.log(line)
    for (const text of lines) console.log(text)
    console.log()
    console.log(`Requests sent: ${client.count()}`)
    for (const [name, value] of client.headers)
      console.log(`Figma said ${name}: ${value}`)
    console.log(line)
    console.log(
      'Read it through before sharing: names are masked and no address is printed.',
    )
  } catch (error) {
    const code = failureCode(error)
    console.error(`Could not reach Figma (${code}).`)
    if (/CERT|ISSUER|SELF_SIGNED/.test(code))
      console.error(
        'Your network checks secure connections with its own certificate, which Node.js does not know. Ask IT for the certificate file and set NODE_EXTRA_CA_CERTS to it. Do not switch the check off.',
      )
    else if (!proxyUrl)
      console.error(
        'If your browser goes through a proxy, run it again with HTTPS_PROXY set, for example: HTTPS_PROXY=http://proxy.example:8080 node figma-check.mjs',
      )
    process.exitCode = 1
  }
}

// Run as a program, not when its parts are imported.
if (basename(process.argv[1] ?? '').startsWith('figma-check.')) await main()
