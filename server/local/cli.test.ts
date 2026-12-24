import { describe, expect, it } from 'vitest'
import { oldNodeWarning, parseCommand, readsSystemCertificates } from './cli'

describe('starting on an older Node.js', () => {
  it('warns on Node.js 20, with the version and where to get a newer one', () => {
    const warning = oldNodeWarning('v20.20.1')
    expect(warning).toContain('This computer has Node.js 20.20.1.')
    expect(warning).toContain('Steerloom needs 22 or newer')
    expect(warning).toContain('software catalogue or nodejs.org')
  })

  it('says nothing on Node.js 22 and newer, or a version it cannot read', () => {
    expect(oldNodeWarning('v22.12.0')).toBeUndefined()
    expect(oldNodeWarning('v24.1.0')).toBeUndefined()
    expect(oldNodeWarning('unknown')).toBeUndefined()
  })

  it('warns when Node.js cannot read the computer’s certificates', () => {
    // A Node.js 22 from before the functions Steerloom needs: it starts, and
    // then meets certificate errors on a company network.
    const warning = oldNodeWarning('v22.14.0', false)
    expect(warning).toContain('This computer has Node.js 22.14.0')
    expect(warning).toContain('cannot read the computer’s own certificates')
    expect(warning).toContain('certificate error')
    expect(warning).toContain('Node.js 22.19 (or 24.5 in the 24 line) or newer')
    expect(warning).toContain('software catalogue or nodejs.org')
    // One that can read them is not warned, whatever its number.
    expect(oldNodeWarning('v22.14.0', true)).toBeUndefined()
    // An older major keeps its own, first warning.
    expect(oldNodeWarning('v20.20.1', false)).toContain('needs 22 or newer')
  })

  it('asks Node.js itself whether it can read them', () => {
    const fn = () => []
    expect(readsSystemCertificates({})).toBe(false)
    // 22.15 to 22.18: the first function without the second.
    expect(readsSystemCertificates({ getCACertificates: fn })).toBe(false)
    expect(
      readsSystemCertificates({
        getCACertificates: fn,
        setDefaultCACertificates: fn,
      }),
    ).toBe(true)
  })

  it('belongs to starting only: stop, status and version still answer', () => {
    expect(parseCommand([])).toEqual({ run: 'start', open: true })
    expect(parseCommand(['stop']).run).toBe('stop')
    expect(parseCommand(['version']).run).toBe('version')
  })
})
