// @vitest-environment node
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { AiClient } from '../ai/client'
import { AzureDevOpsClient } from '../azure-devops/client'
import { FigmaClient } from '../figma/client'
import { GithubClient, GithubError } from '../github/client'
import { JiraClient } from '../jira/jira-client'
import { TrelloClient } from '../trello/client'
import { loadAtlassianProvider } from '../workspace/atlassian'
import { outbound, proxySignInMessage } from './outbound'
import { proxyAgent } from './proxy-agent'

/** A proxy on this computer that turns every request back with one status. */
let proxy: Server
let address: string
let status = 407
let asked: string[] = []
beforeAll(async () => {
  proxy = createServer()
  proxy.on('connect', ({ url }, socket) => {
    asked.push(url!)
    socket.end(
      `HTTP/1.1 ${status} Refused\r\nProxy-Authenticate: NTLM\r\nContent-Length: 0\r\n\r\n`,
    )
  })
  await new Promise<void>((done) => proxy.listen(0, '127.0.0.1', done))
  address = `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`
})
afterAll(() => {
  proxy.close()
})
beforeEach(() => {
  asked = []
  status = 407
  vi.stubEnv('NO_PROXY', '')
})
afterEach(() => vi.unstubAllEnvs())

const jira = (hosted = false) =>
  new JiraClient({
    instance: 'fictional',
    baseUrl: 'https://jira.example.invalid',
    pat: 'fictional-pat',
    apiKey: '',
    proxyUrl: address,
    defaultProjectKey: 'DEMO',
    missing: [],
    ...(hosted ? { hosted: true } : {}),
  })
const ai = () =>
  new AiClient({
    source: 'environment',
    format: 'openai',
    endpoint: 'https://ai.example.invalid/v1/chat/completions',
    model: 'fictional-model',
    apiKey: 'fictional-key',
    apiKeyHeader: 'Authorization',
    apiKeyPrefix: 'Bearer ',
    caCertificate: '',
    proxyUrl: address,
    missing: [],
    invalid: [],
  })

describe('a proxy that asks for a sign-in', () => {
  it.each<[string, string, () => Promise<unknown>]>([
    ['Jira', 'jira.example.invalid', () => jira().listBoards('DEMO')],
    [
      'Trello',
      'api.trello.com',
      () =>
        new TrelloClient('fictionalkey', 'fictionaltoken', address).boards(),
    ],
    [
      'Azure DevOps',
      'dev.azure.com',
      () =>
        new AzureDevOpsClient({
          orgUrl: 'https://dev.azure.com/fictional',
          project: 'Fictional',
          token: 'fictional-token',
          proxyUrl: address,
        }).boards(),
    ],
    [
      'Atlassian’s sign-in',
      'auth.atlassian.com',
      () =>
        loadAtlassianProvider({
          STEERLOOM_ATLASSIAN_CLIENT_ID: 'fictional-client',
          STEERLOOM_ATLASSIAN_CLIENT_SECRET: 'fictional-secret',
          HTTPS_PROXY: address,
        })!.refresh('fictional-refresh'),
    ],
    [
      'GitHub',
      'api.github.com',
      () =>
        new GithubClient({
          baseUrl: 'https://github.com',
          token: 'fictional-token',
          proxyUrl: address,
        }).verify(),
    ],
    [
      'Figma',
      'api.figma.com',
      () =>
        new FigmaClient({
          token: 'fictional-token',
          proxyUrl: address,
        }).verify(),
    ],
    ['the AI service', 'ai.example.invalid', () => ai().listModels()],
    ['an AI answer', 'ai.example.invalid', () => ai().verify()],
  ])('is named when it stops %s, and asked once', async (_, host, read) => {
    await expect(read()).rejects.toMatchObject({
      message: `Your network’s proxy asks for a sign-in, which Steerloom does not support. Ask IT for a proxy without one, or for an exception for ${host}.`,
    })
    expect(asked).toEqual([`${host}:443`])
  })

  it('is GitHub’s own kind of failure, which a repository’s line can say', async () => {
    const github = new GithubClient({
      baseUrl: 'https://github.com',
      token: 'fictional-token',
      proxyUrl: address,
    })
    await expect(github.verify()).rejects.toBeInstanceOf(GithubError)
  })

  it('stands for every board of that host', async () => {
    await expect(jira().listBoards('DEMO')).rejects.toMatchObject({
      status: 502,
      reason: 'unreachable',
    })
  })

  it('gets the one answer the hosted site gives for any failure', async () => {
    await expect(jira(true).listBoards('DEMO')).rejects.toMatchObject({
      reason: 'jira-not-reachable-hosted',
      message: expect.not.stringContaining('proxy asks') as string,
    })
  })

  it('is not blamed for another refusal', async () => {
    status = 403
    const agent = proxyAgent(address)
    const failed = await outbound('board', 'https://jira.example.invalid', {
      dispatcher: agent,
    }).catch((caught: unknown) => caught)
    expect(failed).toBeInstanceOf(TypeError)
    expect(proxySignInMessage(failed)).toBeUndefined()
    await agent.close()
  })
})
