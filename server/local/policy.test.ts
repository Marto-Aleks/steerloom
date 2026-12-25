// @vitest-environment node
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MockAgent } from 'undici'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AiClient } from '../ai/client'
import { aiConfigFromKey, readAiKeyInput } from '../ai/workspace-key'
import { AzureDevOpsClient } from '../azure-devops/client'
import { FigmaClient } from '../figma/client'
import { GithubClient } from '../github/client'
import { setOutboundRule } from '../http/outbound'
import { JiraClient } from '../jira/jira-client'
import { TrelloClient } from '../trello/client'
import { loadTrelloProxy } from '../trello/config'
import { loadAtlassianProvider } from '../workspace/atlassian'
import {
  AI_OFF,
  hostAllowed,
  pagePolicy,
  parsePolicy,
  policyFiles,
  policyLines,
  policyRule,
  readPolicy,
  type Policy,
} from './policy'
import { systemProxySettings } from './system-proxy'
import { updateChecker } from './update-check'

const FILE = '/etc/steerloom/policy.json'
const policy = (rules: unknown): Policy =>
  parsePolicy(JSON.stringify(rules), FILE)
const rule = (rules: unknown) => policyRule(policy(rules))!

afterEach(() => setOutboundRule(undefined))

describe('where the file is read', () => {
  it('looks in one fixed place per system', () => {
    expect(policyFiles('linux', {})).toEqual(['/etc/steerloom/policy.json'])
    expect(policyFiles('darwin', {})).toEqual([
      '/Library/Application Support/Steerloom/policy.json',
    ])
    expect(policyFiles('win32', { ProgramData: 'C:\\ProgramData' })).toEqual([
      'C:\\ProgramData\\Steerloom\\policy.json',
    ])
  })

  it('still looks in the standard Windows folder when the setting names another', () => {
    expect(policyFiles('win32', { ProgramData: 'D:\\Elsewhere\\' })).toEqual([
      'C:\\ProgramData\\Steerloom\\policy.json',
      'D:\\Elsewhere\\Steerloom\\policy.json',
    ])
    expect(policyFiles('win32', {})).toEqual([
      'C:\\ProgramData\\Steerloom\\policy.json',
    ])
  })

  it('changes nothing when no file is there', () => {
    const missing = () => {
      throw Object.assign(new Error('none'), { code: 'ENOENT' })
    }
    const none = readPolicy([FILE], missing)
    expect(none.state).toBe('none')
    expect(policyRule(none)).toBe(undefined)
    expect(policyLines(none)).toEqual([])
    expect(pagePolicy(none)).toEqual({ managed: false })
    expect(none.ai.enabled).toBe(true)
    expect(none.updateCheck).toBe(true)
    expect(none.systemProxyLookup).toBe(true)
    expect(none.googleSignIn.enabled).toBe(true)
  })

  it('reads the file from disk, in the forms editors save it', () => {
    const directory = mkdtempSync(join(tmpdir(), 'steerloom-policy-'))
    try {
      const file = join(directory, 'policy.json')
      const text = '{"updateCheck": false}'
      for (const bytes of [
        Buffer.from(text),
        Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(text)]),
        Buffer.concat([
          Buffer.from([0xff, 0xfe]),
          Buffer.from(text, 'utf16le'),
        ]),
        Buffer.concat([
          Buffer.from([0xfe, 0xff]),
          Buffer.from(text, 'utf16le').swap16(),
        ]),
      ]) {
        writeFileSync(file, bytes)
        const read = readPolicy([join(directory, 'absent.json'), file])
        expect(read.state).toBe('active')
        expect(read.file).toBe(file)
        expect(read.updateCheck).toBe(false)
      }
      // Far larger than a policy file can be: not read at all.
      writeFileSync(file, `{"ai": {"allowedHosts": ["${'a'.repeat(70_000)}"]}}`)
      expect(readPolicy([file])).toMatchObject({
        state: 'broken',
        problem: 'It is larger than a policy file can be.',
      })
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })
})

describe('a file that cannot be used', () => {
  const strictest = (broken: Policy) => {
    expect(broken.state).toBe('broken')
    expect(broken.problem).toBeTruthy()
    // AI off, assistant connection off, no update check.
    expect(broken.ai.enabled).toBe(false)
    expect(broken.assistantConnection).toEqual({
      enabled: false,
      allowTitles: false,
    })
    expect(broken.updateCheck).toBe(false)
    const refuses = policyRule(broken)!
    expect(refuses('ai', 'api.openai.com')).toBe(AI_OFF)
    expect(refuses('update', 'github.com')).toBeTruthy()
    // Boards still work, as they did before the file was placed.
    expect(refuses('board', 'jira.example.invalid')).toBe(undefined)
    expect(pagePolicy(broken)).toMatchObject({
      managed: true,
      aiOff: true,
      problem: broken.problem,
    })
  }

  it('puts Steerloom in the strictest state and says why', () => {
    const cases: [text: string, why: RegExp][] = [
      ['{ not json', /not valid JSON/],
      ['[]', /group of settings/],
      ['"off"', /group of settings/],
      ['{"ai": {"enable": false}}', /“ai\.enable” is not a setting/],
      ['{"AI": {"enabled": false}}', /“the file\.AI” is not a setting/],
      ['{"ai": {"enabled": "no"}}', /“ai\.enabled” must be true or false/],
      ['{"ai": false}', /“ai” must be a group/],
      ['{"updateCheck": 0}', /“updateCheck” must be true or false/],
      ['{"boards": {"allowedHosts": "jira.example.com"}}', /must be a list/],
      [
        '{"boards": {"allowedHosts": ["https://jira.example.com"]}}',
        /host names only/,
      ],
      ['{"boards": {"allowedHosts": ["jira.example.com:8443"]}}', /host names/],
      ['{"boards": {"allowedHosts": ["jira.example.com/path"]}}', /host names/],
      ['{"boards": {"allowedHosts": ["*"]}}', /host names/],
      ['{"boards": {"allowedHosts": ["*.*.example.com"]}}', /host names/],
      ['{"boards": {"allowedHosts": [""]}}', /host names/],
      ['{"boards": {"allowedHosts": [42]}}', /host names/],
      ['{"codeHosts": {"allowedHosts": [null]}}', /host names/],
      [
        `{"ai": {"allowedHosts": [${Array.from({ length: 201 }, (_, index) => `"h${index}.example.com"`).join(',')}]}}`,
        /more than 200/,
      ],
    ]
    for (const [text, why] of cases) {
      const broken = parsePolicy(text, FILE)
      expect(broken.problem, text).toMatch(why)
      strictest(broken)
    }
  })

  it('does the same when the file is there but cannot be read', () => {
    const denied = readPolicy([FILE], () => {
      throw Object.assign(new Error('denied'), { code: 'EACCES' })
    })
    expect(denied.problem).toBe('Steerloom could not read it.')
    strictest(denied)
    // A folder where the file should be.
    strictest(
      readPolicy([FILE], () => {
        throw Object.assign(new Error('folder'), { code: 'EISDIR' })
      }),
    )
  })
})

describe('what each setting does', () => {
  it('is open in everything the file does not mention', () => {
    const empty = policy({})
    expect(empty.state).toBe('active')
    const open = policyRule(empty)!
    for (const purpose of [
      'ai',
      'board',
      'code',
      'design',
      'account',
      'update',
    ] as const)
      expect(open(purpose, 'anything.example.invalid')).toBe(undefined)
    expect(policyLines(empty)).toEqual([])
    expect(pagePolicy(empty)).toEqual({ managed: true, rules: [] })
  })

  it('ai.enabled: false refuses every AI host', () => {
    expect(rule({ ai: { enabled: false } })('ai', 'api.openai.com')).toBe(
      AI_OFF,
    )
    expect(rule({ ai: { enabled: true } })('ai', 'api.openai.com')).toBe(
      undefined,
    )
    expect(rule({ boards: {} })('ai', 'api.openai.com')).toBe(undefined)
    expect(pagePolicy(policy({ ai: { enabled: false } }))).toEqual({
      managed: true,
      aiOff: true,
      rules: ['Steerloom AI is off'],
    })
  })

  it('ai.allowedHosts: only those hosts may be the AI service', () => {
    const only = rule({ ai: { allowedHosts: ['AI.Company.Example'] } })
    expect(only('ai', 'ai.company.example')).toBe(undefined)
    expect(only('ai', 'api.openai.com')).toBe(
      'Your organisation allows only: ai.company.example.',
    )
    // The list is about the AI service, nothing else.
    expect(only('board', 'jira.example.invalid')).toBe(undefined)
    expect(rule({ ai: {} })('ai', 'api.openai.com')).toBe(undefined)
    expect(rule({ ai: { allowedHosts: [] } })('ai', 'api.openai.com')).toBe(
      'Your organisation allows none here.',
    )
  })

  it('boards.allowedHosts: only those hosts may be connected as a board', () => {
    const only = rule({
      boards: { allowedHosts: ['jira.company.example', '*.atlassian.net'] },
    })
    expect(only('board', 'jira.company.example')).toBe(undefined)
    expect(only('board', 'team.atlassian.net')).toBe(undefined)
    expect(only('board', 'api.trello.com')).toBe(
      'Your organisation allows only: jira.company.example, *.atlassian.net.',
    )
    expect(only('board', 'atlassian.net')).toBeTruthy()
    expect(only('board', 'evilatlassian.net')).toBeTruthy()
    expect(only('board', 'team.atlassian.net.example.invalid')).toBeTruthy()
    expect(only('code', 'api.github.com')).toBe(undefined)
    expect(rule({})('board', 'api.trello.com')).toBe(undefined)
  })

  it('codeHosts.allowedHosts: only those hosts may be read for pull requests', () => {
    const only = rule({ codeHosts: { allowedHosts: ['git.company.example'] } })
    expect(only('code', 'git.company.example')).toBe(undefined)
    expect(only('code', 'api.github.com')).toBe(
      'Your organisation allows only: git.company.example.',
    )
    expect(only('board', 'api.github.com')).toBe(undefined)
    expect(rule({})('code', 'api.github.com')).toBe(undefined)
  })

  it('figma.enabled, googleSignIn.enabled and updateCheck switch one thing off each', () => {
    const off = rule({
      figma: { enabled: false },
      googleSignIn: { enabled: false },
      updateCheck: false,
    })
    expect(off('design', 'api.figma.com')).toMatch(/Figma off/)
    expect(off('account', 'accounts.google.com')).toMatch(/Google off/)
    expect(off('update', 'github.com')).toMatch(/update check off/)
    expect(off('ai', 'api.openai.com')).toBe(undefined)
    const on = rule({
      figma: { enabled: true },
      googleSignIn: { enabled: true },
      updateCheck: true,
    })
    for (const [purpose, host] of [
      ['design', 'api.figma.com'],
      ['account', 'accounts.google.com'],
      ['update', 'github.com'],
    ] as const)
      expect(on(purpose, host)).toBe(undefined)
  })

  it('says each rule in force in one line', () => {
    expect(
      policyLines(
        policy({
          ai: { allowedHosts: ['ai.company.example'] },
          boards: { allowedHosts: ['jira.company.example'] },
          codeHosts: { allowedHosts: [] },
          figma: { enabled: false },
          googleSignIn: { enabled: false },
          assistantConnection: { enabled: false, allowTitles: false },
          updateCheck: false,
          systemProxyLookup: false,
        }),
      ),
    ).toEqual([
      'Steerloom AI only on: ai.company.example',
      'Boards only on: jira.company.example',
      'Pull requests: no host is allowed',
      'Figma is off',
      'Sign-in with Google is off',
      'No check for a newer version',
      'The computer’s proxy settings are not read',
    ])
    // The reserved keys are read and say nothing: this version has no
    // assistant connection.
    expect(
      policyLines(policy({ assistantConnection: { allowTitles: false } })),
    ).toEqual([])
    expect(policy({ assistantConnection: {} }).assistantConnection).toEqual({
      enabled: true,
      allowTitles: true,
    })
  })

  it('matches a host by its whole name, or under a starred one', () => {
    expect(hostAllowed('Jira.Example.com.', ['jira.example.com'])).toBe(true)
    expect(hostAllowed('a.b.example.com', ['*.example.com'])).toBe(true)
    expect(hostAllowed('example.com', ['*.example.com'])).toBe(false)
    expect(hostAllowed('notexample.com', ['*.example.com'])).toBe(false)
    expect(hostAllowed('example.com.evil.invalid', ['example.com'])).toBe(false)
    expect(hostAllowed('10.1.2.3', ['10.1.2.3'])).toBe(true)
    expect(hostAllowed('10.1.2.30', ['10.1.2.3'])).toBe(false)
    expect(policy({ ai: { allowedHosts: ['[::1]', 'jira_prod'] } }).state).toBe(
      'active',
    )
  })

  it('systemProxyLookup: false starts no program to read the proxy', () => {
    const run = vi.fn(() => '')
    const off = policy({ systemProxyLookup: false })
    for (const platform of ['darwin', 'win32', 'linux'] as const)
      expect(
        systemProxySettings(platform, { enabled: off.systemProxyLookup, run }),
      ).toEqual({ proxy: '', bypass: '' })
    expect(run).not.toHaveBeenCalled()
    systemProxySettings('darwin', {
      enabled: policy({}).systemProxyLookup,
      run,
    })
    expect(run).toHaveBeenCalledTimes(1)
  })
})

describe('at the point of connection', () => {
  /** A stand-in for the outside world that counts what reaches it. */
  function world(origin: string) {
    const agent = new MockAgent()
    agent.disableNetConnect()
    let reached = 0
    agent
      .get(origin)
      .intercept({ path: () => true, method: () => true })
      .reply(() => {
        reached += 1
        return {
          statusCode: 200,
          data: { content: [{ type: 'text', text: 'OK' }] },
        }
      })
      .persist()
    return { agent, reached: () => reached }
  }
  const anthropic = (agent: MockAgent) =>
    new AiClient(
      aiConfigFromKey(
        readAiKeyInput({ provider: 'anthropic', apiKey: 'fictional-key-123' }),
        { dispatcher: agent },
      ),
    )

  it('with ai.enabled false, no connection to an AI host is attempted', async () => {
    const { agent, reached } = world('https://api.anthropic.com')
    setOutboundRule(rule({ ai: { enabled: false } }))
    await expect(anthropic(agent).verify()).rejects.toMatchObject({
      status: 403,
      message: AI_OFF,
    })
    await expect(anthropic(agent).listModels()).rejects.toMatchObject({
      status: 403,
      message: AI_OFF,
    })
    expect(reached()).toBe(0)
  })

  it('AI questions go only to a host on the list', async () => {
    const { agent, reached } = world('https://api.anthropic.com')
    setOutboundRule(rule({ ai: { allowedHosts: ['ai.company.example'] } }))
    await expect(anthropic(agent).verify()).rejects.toMatchObject({
      status: 403,
      message: 'Your organisation allows only: ai.company.example.',
    })
    expect(reached()).toBe(0)
    setOutboundRule(rule({ ai: { allowedHosts: ['api.anthropic.com'] } }))
    await anthropic(agent).verify()
    expect(reached()).toBe(1)
    // And with no policy at all, as before.
    setOutboundRule(policyRule(readPolicy([])))
    await anthropic(agent).verify()
    expect(reached()).toBe(2)
  })

  it('a board whose host is not allowed is not contacted', async () => {
    const message = 'Your organisation allows only: jira.company.example.'
    setOutboundRule(
      rule({ boards: { allowedHosts: ['jira.company.example'] } }),
    )
    const jira = world('https://jira.other.example.invalid')
    await expect(
      new JiraClient({
        baseUrl: 'https://jira.other.example.invalid',
        instance: 'other',
        pat: 'fictional-token',
        apiKey: '',
        proxyUrl: '',
        defaultProjectKey: 'ABC',
        missing: [],
        dispatcher: jira.agent,
      }).listBoards('ABC'),
    ).rejects.toMatchObject({ status: 403, message })
    expect(jira.reached()).toBe(0)

    const azure = world('https://dev.azure.com')
    await expect(
      new AzureDevOpsClient({
        orgUrl: 'https://dev.azure.com/fictional-org',
        project: 'Fictional',
        token: 'fictional-token',
        dispatcher: azure.agent,
      }).verify(),
    ).rejects.toThrow(message)
    expect(azure.reached()).toBe(0)

    // Trello has no stand-in: a refused request never needs one.
    await expect(
      new TrelloClient('fictional-key', 'fictional-token').boards(),
    ).rejects.toThrow(message)
  })

  it('holds on the direct way too: an exception to the proxy allows nothing', async () => {
    const message = 'Your organisation allows only: jira.company.example.'
    const asked = vi.fn()
    const only = rule({ boards: { allowedHosts: ['jira.company.example'] } })
    setOutboundRule((purpose, host) => {
      asked(purpose, host)
      return only(purpose, host)
    })
    // The proxy cannot be reached, so a request that went out would fail with
    // other words than the policy's.
    const proxy = 'http://127.0.0.1:9'
    const exceptions = '*.trello.com,*.atlassian.com'
    vi.stubEnv('NO_PROXY', exceptions)
    try {
      const directory = mkdtempSync(join(tmpdir(), 'steerloom-policy-'))
      try {
        const way = loadTrelloProxy(proxy, directory, { NO_PROXY: exceptions })
        expect(way).toBeUndefined()
        await expect(
          new TrelloClient('fictional-key', 'fictional-token', way).boards(),
        ).rejects.toThrow(message)
      } finally {
        rmSync(directory, { recursive: true, force: true })
      }
      const atlassian = loadAtlassianProvider({
        STEERLOOM_ATLASSIAN_CLIENT_ID: 'fictional-client',
        STEERLOOM_ATLASSIAN_CLIENT_SECRET: 'fictional-secret',
        HTTPS_PROXY: proxy,
      })!
      await expect(atlassian.exchange('fictional-code')).rejects.toThrow(
        message,
      )
      await expect(atlassian.refresh('fictional-token')).rejects.toThrow(
        message,
      )
      await expect(atlassian.resources('fictional-token')).rejects.toThrow(
        message,
      )
    } finally {
      vi.unstubAllEnvs()
    }
    expect(asked.mock.calls).toEqual([
      ['board', 'api.trello.com'],
      ['board', 'auth.atlassian.com'],
      ['board', 'auth.atlassian.com'],
      ['board', 'api.atlassian.com'],
    ])
  })

  it('a saved board on an allowed host keeps working', async () => {
    setOutboundRule(
      rule({ boards: { allowedHosts: ['jira.company.example'] } }),
    )
    const jira = world('https://jira.company.example')
    await new JiraClient({
      baseUrl: 'https://jira.company.example',
      instance: 'company',
      pat: 'fictional-token',
      apiKey: '',
      proxyUrl: '',
      defaultProjectKey: 'ABC',
      missing: [],
      dispatcher: jira.agent,
    })
      .listBoards('ABC')
      .catch(() => undefined)
    expect(jira.reached()).toBeGreaterThan(0)
  })

  it('pull requests are read only from an allowed code host, and Figma only when on', async () => {
    setOutboundRule(
      rule({
        codeHosts: { allowedHosts: ['git.company.example'] },
        figma: { enabled: false },
      }),
    )
    const github = world('https://api.github.com')
    await expect(
      new GithubClient({
        baseUrl: 'https://github.com',
        token: 'fictional-token',
        dispatcher: github.agent,
      }).verify(),
    ).rejects.toThrow('Your organisation allows only: git.company.example.')
    expect(github.reached()).toBe(0)
    const figma = world('https://api.figma.com')
    await expect(
      new FigmaClient({
        token: 'fictional-token',
        dispatcher: figma.agent,
      }).verify(),
    ).rejects.toThrow('Your organisation has switched Figma off.')
    expect(figma.reached()).toBe(0)
  })

  it('updateCheck: false asks nobody for a newer version', async () => {
    const asked = vi.fn()
    setOutboundRule((purpose, host) => {
      asked(purpose, host)
      return rule({ updateCheck: false })(purpose, host)
    })
    // What main.ts does with the policy: the checker is not started at all.
    const off = policy({ updateCheck: false })
    const quiet = updateChecker({
      current: '2026.1.1',
      enabled: off.updateCheck,
    })
    quiet.start()
    await quiet.check()
    expect(await quiet.state(true)).toMatchObject({ available: false })
    expect(asked).not.toHaveBeenCalled()
    // And were it started anyway, the request would still be refused.
    const stray = updateChecker({ current: '2026.1.1' })
    await stray.check()
    expect(asked).toHaveBeenCalledExactlyOnceWith('update', 'github.com')
    expect(await stray.state()).toMatchObject({ available: false })
  })
})
