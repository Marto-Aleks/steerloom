// @vitest-environment node
import { expect, it, vi } from 'vitest'
import {
  addExceptions,
  parseScutilBypass,
  parseScutilProxy,
  parseWindowsBypass,
  parseWindowsProxy,
  systemProxyLookupEnabled,
  systemProxySettings,
  regProgram,
} from './system-proxy'

it('reads the macOS HTTPS proxy, then HTTP, and ignores disabled ones', () => {
  const mac = `<dictionary> {
  HTTPEnable : 1
  HTTPPort : 8080
  HTTPProxy : proxy.example.invalid
  HTTPSEnable : 1
  HTTPSPort : 3128
  HTTPSProxy : localhost
  ProxyAutoConfigEnable : 1
}`
  expect(parseScutilProxy(mac)).toBe('http://localhost:3128')
  expect(
    parseScutilProxy(mac.replace('HTTPSEnable : 1', 'HTTPSEnable : 0')),
  ).toBe('http://proxy.example.invalid:8080')
  expect(
    parseScutilProxy('<dictionary> {\n  ProxyAutoConfigEnable : 1\n}'),
  ).toBe('')
})

it('reads the Windows proxy in both formats and only when enabled', () => {
  const on = (server: string) =>
    `    ProxyEnable    REG_DWORD    0x1\n    ProxyServer    REG_SZ    ${server}\n`
  expect(parseWindowsProxy(on('proxy.example.invalid:8080'))).toBe(
    'http://proxy.example.invalid:8080',
  )
  expect(
    parseWindowsProxy(
      on('http=web.example.invalid:80;https=secure.example.invalid:443'),
    ),
  ).toBe('http://secure.example.invalid:443')
  expect(
    parseWindowsProxy(on('proxy.example.invalid:8080').replace('0x1', '0x0')),
  ).toBe('')
})

it('reads the addresses the computer reaches without its proxy', () => {
  const mac = `<dictionary> {
  ExceptionsList : <array> {
    0 : *.local
    1 : 169.254/16
    2 : *.example.invalid
  }
  ExcludeSimpleHostnames : 1
  HTTPSEnable : 1
}`
  expect(parseScutilBypass(mac)).toBe(
    '*.local,169.254/16,*.example.invalid,<local>',
  )
  expect(
    parseScutilBypass(
      mac.replace('Hostnames : 1', 'Hostnames : 0').replace('local\n', 'x\n'),
    ),
  ).toBe('*.x,169.254/16,*.example.invalid')
  expect(parseScutilBypass('<dictionary> {\n  HTTPSEnable : 1\n}')).toBe('')
  const windows = (list: string) =>
    parseWindowsBypass(
      `    ProxyEnable    REG_DWORD    0x1\r\n    ProxyOverride    REG_SZ    ${list}\r\n    ProxyServer    REG_SZ    proxy.example.invalid:80\r\n`,
    )
  expect(windows('*.example.invalid;10.*;<local>')).toBe(
    '*.example.invalid,10.*,<local>',
  )
  expect(windows('*.example.invalid; 10.* ;tfs')).toBe(
    '*.example.invalid,10.*,tfs',
  )
  // An empty value does not take the next line for its own.
  expect(windows('')).toBe('')
})

it('keeps the computer’s exceptions when one more is named by hand', () => {
  const after = (environment: NodeJS.ProcessEnv, bypass = '*.example.com') => {
    addExceptions(bypass, environment)
    return environment
  }
  expect(after({})).toEqual({ NO_PROXY: '*.example.com' })
  expect(after({ NO_PROXY: 'jira.example.org' })).toEqual({
    NO_PROXY: 'jira.example.org,*.example.com',
  })
  // Whichever name is looked at, it is the same list.
  expect(after({ no_proxy: 'jira.example.org' })).toEqual({
    NO_PROXY: 'jira.example.org,*.example.com',
    no_proxy: 'jira.example.org,*.example.com',
  })
  expect(after({ NO_PROXY: 'jira.example.org' }, '')).toEqual({
    NO_PROXY: 'jira.example.org',
  })
  expect(after({}, '')).toEqual({})
})

it('reads the settings with one fixed program, never through a shell', () => {
  const run = vi.fn(() => '')
  systemProxySettings('darwin', { run })
  expect(run).toHaveBeenCalledWith('/usr/sbin/scutil', ['--proxy'], {
    encoding: 'utf8',
    timeout: 3000,
  })
  run.mockClear()
  systemProxySettings('win32', { run })
  expect(run).toHaveBeenCalledTimes(1)
  const [file, args, options] = run.mock.calls[0] as unknown as [
    string,
    string[],
    Record<string, unknown>,
  ]
  // By its full path in the system folder: a file named reg.exe in the
  // folder Steerloom runs in is never the one that starts.
  expect(file).toBe(regProgram())
  expect(regProgram({ SystemRoot: 'D:\\Windows' })).toBe(
    'D:\\Windows\\System32\\reg.exe',
  )
  expect(regProgram({})).toBe('C:\\Windows\\System32\\reg.exe')
  expect(args[0]).toBe('query')
  expect(options).not.toHaveProperty('shell')
  // Elsewhere there is nothing to read, and nothing is started.
  run.mockClear()
  expect(systemProxySettings('linux', { run })).toEqual({
    proxy: '',
    bypass: '',
  })
  expect(run).not.toHaveBeenCalled()
})

it('starts no program when the lookup is switched off', () => {
  for (const off of ['off', 'OFF', ' off ', '0', 'false', 'no'])
    expect(systemProxyLookupEnabled(off)).toBe(false)
  for (const on of [undefined, '', 'on', 'yes', '1'])
    expect(systemProxyLookupEnabled(on)).toBe(true)
  const run = vi.fn(() => {
    throw new Error('A program was started with the lookup off.')
  })
  for (const platform of ['darwin', 'win32', 'linux'] as const)
    expect(
      systemProxySettings(platform, {
        enabled: systemProxyLookupEnabled('off'),
        run,
      }),
    ).toEqual({ proxy: '', bypass: '' })
  expect(run).not.toHaveBeenCalled()
})
