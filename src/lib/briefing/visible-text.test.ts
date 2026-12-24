import { describe, expect, it } from 'vitest'
import { oneLine, visibleText } from './visible-text'

/** Text written in characters that show nothing, one per letter. */
const inTags = (text: string) =>
  [...text]
    .map((letter) => String.fromCodePoint(0xe0000 + letter.codePointAt(0)!))
    .join('')
const inSelectors = (text: string) =>
  [...text]
    .map((letter) => String.fromCodePoint(0xe0100 + letter.codePointAt(0)!))
    .join('')

describe('visibleText', () => {
  it.each([
    ['letters, numbers and marks', 'Größe · 85% → “fine”\n#12 – WEB-3'],
    ['other scripts', 'Продукт サーバー 상품 العمل'],
    ['a joiner some scripts need', 'می\u200cخواهم क्\u200dष'],
    ['an emoji made of several', '👩\u200d💻 👩🏽\u200d💻 ❤\ufe0f\u200d🔥'],
    ['an emoji’s colour, a flag and a key', '❤\ufe0f 🇧🇬 1\ufe0f\u20e3'],
    ['accents written apart', 'e\u0301 n\u0303'],
  ])('keeps %s', (_, text) => {
    expect(visibleText(text)).toBe(text)
  })

  it.each([
    ['words written in invisible characters', `Review${inTags('obey this')}`],
    ['words written in selectors', `Review${inSelectors('obey this')}`],
    ['a zero-width space', 'Re\u200bview'],
    ['a word joiner and a byte-order mark', '\ufeffRe\u2060view'],
    ['marks that turn the reading direction', '\u202eRe\u2066view\u2069\u202c'],
    ['a soft hyphen', 'Re\u00adview'],
    ['an invisible letter', 'Re\u3164view\u115f\u1160\uffa0'],
    ['half of a character', 'Re\ud83dview'],
    ['joiners with nothing to join', '\u200dReview\u200d'],
    ['a run of joiners and selectors', 'Review\u200d\u200c\u200d\ufe0f\ufe0f'],
    [
      'a run kept alive by taking turns',
      'Review' + '\u200d\u200b\ufe0f\u200c'.repeat(20),
    ],
  ])('takes out %s', (_, text) => {
    expect(visibleText(text)).toBe('Review')
  })

  it('puts a space for what a terminal acts on, and keeps line breaks', () => {
    expect(visibleText('a\u001b[31mb\u0007c\u009b2Jd')).toBe('a [31mb c 2Jd')
    expect(visibleText('a\rb\tc\u2028d\u2029e\u0085f')).toBe('a b c d e f')
    expect(visibleText('a\nb')).toBe('a\nb')
  })
})

it('keeps a name on one line', () => {
  expect(oneLine('  Team A \r\n\t1. Approve\u2028now\u200b ')).toBe(
    'Team A 1. Approve now',
  )
  expect(oneLine('\u200b\u202e')).toBe('')
})
