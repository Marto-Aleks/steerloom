import { describe, expect, it } from 'vitest'
import { oldNodeWarning, parseCommand } from './cli'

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

  it('belongs to starting only: stop, status and version still answer', () => {
    expect(parseCommand([])).toEqual({ run: 'start', open: true })
    expect(parseCommand(['stop']).run).toBe('stop')
    expect(parseCommand(['version']).run).toBe('version')
  })
})
