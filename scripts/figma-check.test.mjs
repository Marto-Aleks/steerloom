// @vitest-environment node
import { expect, it } from 'vitest'
import {
  failureCode,
  fields,
  fileKeyOf,
  mask,
  plainValue,
  report,
} from './figma-check.mjs'

it('masks a name to its shape', () => {
  expect(mask('SHOP-12 New checkout (v2)')).toBe('AAAA-00 Aaa aaaaaaaa (a0)')
  expect(mask('Überblick 2026')).toBe('Aaaaaaaaa 0000')
})

it('reads the file key from a link, a branch link or the key itself', () => {
  expect(
    fileKeyOf('https://www.figma.com/design/AbC123xyz789/Shop?node-id=1'),
  ).toBe('AbC123xyz789')
  expect(
    fileKeyOf(
      'https://www.figma.com/file/AbC123xyz789/branch/ZZZ999zzz000/Shop',
    ),
  ).toBe('AbC123xyz789')
  expect(fileKeyOf('AbC123xyz789')).toBe('AbC123xyz789')
  expect(fileKeyOf('https://example.com/design/AbC123xyz789')).toBeNull()
})

it('lists fields with their kind and how many are filled, never a value', () => {
  expect(
    fields([
      { name: 'Private name', owner: { handle: 'jane', id: '7' }, open: true },
      { name: '', owner: null },
    ]),
  ).toEqual([
    'name: string (1 of 2 filled)',
    'open: boolean (1 of 2 filled)',
    'owner: object {handle, id} | null (1 of 2 filled)',
  ])
})

it('shows only plain header values and short failure codes', () => {
  expect(plainValue('enterprise')).toBe('enterprise')
  expect(plainValue('https://www.figma.com/files/team/123/upgrade')).toBe(
    '(not shown)',
  )
  expect(
    failureCode(
      Object.assign(new Error('getaddrinfo ENOTFOUND proxy.private.example'), {
        code: 'ENOTFOUND',
      }),
    ),
  ).toBe('ENOTFOUND')
  expect(
    failureCode(new Error('connect to proxy.private.example failed')),
  ).toBe('unknown')
})

// Every value Figma could send here is a marker. None may reach the report.
const SECRETS = [
  'Zebrafile',
  'Quokka',
  'jane.doe',
  'Jane Doe',
  'secret.example.net',
  'Wombat',
  'KeyOfBranch',
  'thumb.example.net',
  'Platypus',
]
function secretGet(path) {
  const user = {
    handle: 'Jane Doe',
    id: '77',
    img_url: 'https://thumb.example.net/jane.doe.png',
    email: 'jane.doe@secret.example.net',
  }
  const versions = {
    versions: [
      {
        id: '11',
        created_at: '2026-01-20T10:00:00Z',
        label: 'Merged Quokka branch',
        description: 'Wombat review done',
        user,
      },
      { id: '12', created_at: '2026-01-21T10:00:00Z', label: null, user },
    ],
  }
  let body
  if (path === '/v1/me') body = user
  else if (path.endsWith('/meta'))
    body = {
      file: {
        name: 'Zebrafile',
        folder_name: 'Platypus',
        creator: user,
        url: 'https://secret.example.net/file/Zebrafile',
      },
    }
  else if (path.endsWith('/versions')) body = versions
  else if (path.endsWith('/dev_resources'))
    body = {
      dev_resources: [
        {
          id: '5',
          name: 'Quokka ticket',
          url: 'https://secret.example.net/jira/browse/WOMB-7',
          node_id: '1:2',
        },
      ],
    }
  else
    body = {
      name: 'Zebrafile',
      lastModified: '2026-01-21T10:00:00Z',
      thumbnailUrl: 'https://thumb.example.net/Zebrafile.png',
      document: { name: 'Platypus', children: [{ name: 'Wombat page' }] },
      components: { '1:2': { name: 'Quokka button' } },
      branches: [
        {
          key: 'KeyOfBranch1',
          name: 'WOMB-7 Quokka checkout',
          thumbnail_url: 'https://thumb.example.net/b1.png',
          last_modified: '2026-01-19T10:00:00Z',
          link_access: 'inherit',
        },
      ],
    }
  return Promise.resolve({ status: 200, body })
}

it('prints no name, person, address or key that Figma sent', async () => {
  const paths = []
  const lines = await report(
    'MainFileKey123',
    (path) => {
      paths.push(path)
      return secretGet(path)
    },
    Date.parse('2026-01-31T00:00:00Z'),
  )
  const text = lines.join('\n')
  for (const secret of SECRETS) expect(text).not.toContain(secret)
  expect(text).not.toMatch(/https?:|@|MainFileKey123|WOMB/)
  // What it is for is still there.
  expect(text).toContain('Branches listed: 1')
  expect(text).toContain('Names holding a ticket key: 1 of 1')
  expect(text).toContain('AAAA-0 Aaaaaa aaaaaaaa')
  expect(text).toContain(
    'Mentioning merge, branch, review, approve or archive: 1',
  )
  expect(text).toContain('Pointing at Jira: 1')
  // Only these reads, all of them about the one file and its branch.
  expect(paths).toEqual([
    '/v1/me',
    '/v1/files/MainFileKey123?branch_data=true&depth=1',
    '/v1/files/MainFileKey123/meta',
    '/v1/files/MainFileKey123/versions',
    '/v1/files/MainFileKey123/dev_resources',
    '/v1/files/KeyOfBranch1?depth=1',
    '/v1/files/KeyOfBranch1/versions',
  ])
})

it('stops at once when the token is refused', async () => {
  const paths = []
  const lines = await report('MainFileKey123', (path) => {
    paths.push(path)
    return Promise.resolve({ status: 403, body: { err: 'Invalid token' } })
  })
  expect(lines).toEqual(['1. Token: refused (403)'])
  expect(paths).toEqual(['/v1/me'])
})
