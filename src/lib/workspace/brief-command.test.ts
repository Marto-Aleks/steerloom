import { expect, it } from 'vitest'
import { briefCommand, comparableName } from './brief-command'

const BRIEF = 'steerloom brief'
/* Fictional dashboards: no real board. */
const board = (name: string, id = 'jira-1:42') => ({ id, name })

it('names the dashboard as it is called, with a word for another message', () => {
  const checkout = board('Checkout')
  expect(briefCommand(BRIEF, checkout, [checkout])).toBe(
    'steerloom brief "Checkout"',
  )
  expect(briefCommand(BRIEF, checkout, [checkout], 'sprint')).toBe(
    'steerloom brief "Checkout" --sprint',
  )
  expect(briefCommand(BRIEF, checkout, [checkout], 'week')).toBe(
    'steerloom brief "Checkout" --week',
  )
  // Typed as this computer takes it.
  expect(
    briefCommand('~/.local/bin/steerloom brief', checkout, [checkout]),
  ).toBe('~/.local/bin/steerloom brief "Checkout"')
})

it.each([
  'Product delivery · Demo',
  'Zahlung (EU) - Team 2',
  'Продукт, доставка',
  'サーバー',
  'Web/iOS + Android #3',
])('takes a plain name as it is: %s', (name) => {
  expect(briefCommand(BRIEF, board(name), [])).toBe(`steerloom brief "${name}"`)
})

it.each([
  ['a quotation mark that ends the name', 'x"; touch pwned; "'],
  ['a dollar sign', '$(touch pwned)'],
  ['a variable', '$HOME'],
  ['a backtick', '`touch pwned`'],
  ['a backslash', 'x\\'],
  ['a line break', 'x\ntouch pwned'],
  ['a carriage return', 'x\rtouch pwned'],
  ['a tab', 'x\tpwned'],
  ['an escape character', 'x\u001b[2J'],
  ['history expansion', 'Go!!'],
  ['a Windows variable', '%PATH%'],
  ['an ampersand, which Windows command files act on', 'R&calc'],
  ['a pipe', 'x|calc'],
  ['a semicolon', 'x;calc'],
  ['a redirect', 'x>file'],
  ['a caret', 'x^calc'],
  ['curly quotation marks, which PowerShell reads as straight ones', '“x”'],
  ['a low quotation mark', '„x“'],
  ['an apostrophe', 'Sam’s board'],
  ['an option', '--sprint'],
  ['a dash first', '-x'],
  ['a mark that turns the reading direction around', 'x\u202egnp'],
  ['an invisible character', 'x\u200bboard'],
  ['an invisible letter', 'x\u3164board'],
  ['an invisible mark', 'x\ufe0fboard'],
  ['a space nobody sees', 'x  board'],
  ['a line separator', 'x\u2028board'],
])('uses the id instead of a name with %s', (_, name) => {
  expect(briefCommand(BRIEF, board(name), [])).toBe('steerloom brief jira-1:42')
})

it('uses the id when two dashboards share a name, however it is written', () => {
  const one = board('Checkout', 'jira-1:42')
  const other = board('  CHECKOUT ', 'jira-1:43')
  expect(briefCommand(BRIEF, one, [one, other])).toBe(
    'steerloom brief jira-1:42',
  )
  expect(
    briefCommand(BRIEF, one, [one, board('Checkout web', 'jira-1:44')]),
  ).toBe('steerloom brief "Checkout"')
})

it('finds a name whatever in it does not show', () => {
  for (const written of [
    'Checkout web',
    '  checkout   WEB ',
    'Check\u200bout web',
    'Checkout\u00a0web',
    'Ｃｈｅｃｋｏｕｔ web',
    'Checkout web\u202e\u0007',
  ])
    expect(comparableName(written)).toBe('checkout web')
})

it('offers nothing when neither the name nor the id is plain', () => {
  expect(briefCommand(BRIEF, board('$(x)', '$(x)'), [])).toBeUndefined()
  expect(briefCommand(BRIEF, board('$(x)', '-x'), [])).toBeUndefined()
})
