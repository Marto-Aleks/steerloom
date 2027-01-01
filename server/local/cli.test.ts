import { describe, expect, it } from 'vitest'
import { briefCommand } from '../../src/lib/workspace/brief-command'
import {
  commandsFor,
  OWN_FOLDER,
  SHORT,
  WINDOWS,
} from '../../src/lib/workspace/install-commands'
import {
  help,
  oldNodeWarning,
  parseCommand,
  readsSystemCertificates,
} from './cli'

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

describe('printing a briefing', () => {
  it('reads the dashboard’s name, with or without quotation marks', () => {
    expect(parseCommand(['boards'])).toEqual({ run: 'boards' })
    expect(parseCommand(['brief'])).toEqual({
      run: 'brief',
      name: '',
      sprint: false,
      week: false,
    })
    for (const words of [['Payments board'], ['Payments', 'board']]) {
      expect(parseCommand(['brief', ...words, '--sprint'])).toEqual({
        run: 'brief',
        name: 'Payments board',
        sprint: true,
        week: false,
      })
      expect(parseCommand(['brief', '--week', ...words])).toEqual({
        run: 'brief',
        name: 'Payments board',
        sprint: false,
        week: true,
      })
    }
  })

  it('takes a number of items and a day as they are typed, to be checked later', () => {
    const asked = {
      run: 'brief',
      name: 'Payments board',
      sprint: false,
      week: false,
    }
    for (const words of [
      ['Payments', 'board', '--items', '40', '--by', '2027-03-31'],
      ['--by=2027-03-31', '--items', '40', 'Payments board'],
    ])
      expect(parseCommand(['brief', ...words])).toEqual({
        ...asked,
        items: '40',
        by: '2027-03-31',
      })
    // A forgotten value does not take the option that follows it.
    expect(
      parseCommand(['brief', 'Payments board', '--items', '--by', '-1']),
    ).toEqual({ ...asked, items: '', by: '-1' })
    expect(parseCommand(['brief', 'Payments board', '--by'])).toEqual({
      ...asked,
      by: '',
    })
    expect(help(commandsFor(SHORT))).toContain('--items 40')
    expect(help(commandsFor(SHORT))).toContain('--by YYYY-MM-DD')
  })

  it('understands every command the page shows', () => {
    // As a terminal hands it over: the words, a quoted name as one of them.
    const typed = (command = '') =>
      [...command.matchAll(/"([^"]*)"|(\S+)/g)]
        .map(([, quoted, word]) => quoted ?? word!)
        .slice(1)
    const board = { id: 'demo:demo-product', name: 'Payments board' }
    const twin = { ...board, id: 'demo:other' }
    for (const form of [OWN_FOLDER, SHORT, WINDOWS]) {
      const { start, stop, status, boards, brief, week } = commandsFor(form)
      expect(parseCommand(typed(start)).run).toBe('start')
      expect(parseCommand(typed(stop)).run).toBe('stop')
      expect(parseCommand(typed(status)).run).toBe('status')
      expect(parseCommand(typed(boards)).run).toBe('boards')
      expect(parseCommand(typed(week))).toMatchObject({ week: true })
      expect(parseCommand(typed(briefCommand(brief, board, [board])))).toEqual({
        run: 'brief',
        name: board.name,
        sprint: false,
        week: false,
      })
      // Two boards with one name: the id finds the right one.
      expect(
        parseCommand(
          typed(briefCommand(brief, board, [board, twin], 'sprint')),
        ),
      ).toEqual({ run: 'brief', name: board.id, sprint: true, week: false })
    }
  })

  it('explains itself instead of guessing at an option it does not have', () => {
    expect(parseCommand(['brief', 'Payments', '--titles'])).toEqual({
      run: 'help',
      unknown: 'brief --titles',
    })
    const text = help(commandsFor(SHORT))
    expect(text).toContain('steerloom boards')
    expect(text).toContain('steerloom brief NAME')
    expect(text).toContain('--week')
    // --no-open alone keeps Steerloom in the window: the help shows the
    // form that does not.
    expect(text).toContain('steerloom start --no-open')
  })

  it('says how the command is typed here when the word alone does not do', () => {
    expect(help(commandsFor(SHORT))).toMatch(/^Steerloom on this computer\.\n/)
    for (const form of [OWN_FOLDER, WINDOWS]) {
      const { start, update, remove } = commandsFor(form)
      const text = help(commandsFor(form))
      expect(text).toContain(`Where it says steerloom, type ${start}\n`)
      expect(text).toContain(`Update:   ${update}\n`)
      expect(text).toContain(`Remove:   ${remove}\n`)
    }
  })
})
