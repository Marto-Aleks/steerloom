// @vitest-environment node
import { expect, it, vi } from 'vitest'
import {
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
  expect(parseScutilBypass(mac)).toBe('*.local,169.254/16,*.example.invalid')
  expect(parseScutilBypass('<dictionary> {\n  HTTPSEnable : 1\n}')).toBe('')
  expect(
    parseWindowsBypass(
      '    ProxyOverride    REG_SZ    *.example.invalid;10.*;<local>\n',
    ),
  ).toBe('*.example.invalid,10.*')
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
