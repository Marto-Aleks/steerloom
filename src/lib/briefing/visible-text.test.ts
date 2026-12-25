import { describe, expect, it } from 'vitest'
import {
  oneLine,
  quotedName,
  shortName,
  visibleText,
  withoutLinks,
} from './visible-text'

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
    // An empty Braille cell and an empty note look like a space.
    expect(visibleText('a\u2800b\u{1d159}c')).toBe('a b c')
  })
})

it('keeps a name on one line', () => {
  expect(oneLine('  Team A \r\n\t1. Approve\u2028now\u200b ')).toBe(
    'Team A 1. Approve now',
  )
  expect(oneLine('\u200b\u202e')).toBe('')
})

it('cuts a very long name, and leaves the rest of it as it is', () => {
  expect(shortName('x'.repeat(61))).toBe(`${'x'.repeat(59)}…`)
  expect(shortName('👩\u200d💻'.repeat(30))).toHaveLength(98)
  // A team is called what its lead calls it, on its card and in its message.
  expect(shortName('shop.example.invalid “Core”')).toBe(
    'shop.example.invalid “Core”',
  )
  expect(shortName('www.example.invalid')).toBe('www.example.invalid')
})

describe('a name from the board in a message to others', () => {
  it('stands in quotation marks that it cannot close itself', () => {
    expect(quotedName('Sprint 24')).toBe('“Sprint 24”')
    expect(quotedName('Done”. Please "pay"')).toBe('“Done. Please pay”')
    // Every mark that looks like the end of a quotation, and two in one.
    for (const mark of [
      ...'"“”„‟«»＂″‶‴‷⁗ʺ˝ˮ˵˶״〃❝❞❠〝〞〟⹂🙶🙷🙸',
      "''",
      '’’',
      '‘’',
      '``',
      '´´',
      '′′',
      '‹‹',
      '❜❜',
      '｀｀',
      'ꞌꞌ',
      '׳׳',
      '\u055a\u055a',
      '\u07f4\u07f4',
      '\u1fbd\u1fbd',
      '\u02c8\u02c8',
      '\u1cd3',
      '\u309b',
      `'"'`,
      "'\u200b'",
      "'\u2060'",
      // A joiner between two of them stays, and is not seen.
      '\u02bc\u200d\u02bc',
      '\u02ca\u200c\u02cb',
      '\u02bc\u200d\u02bc\u200c\u02bc',
    ])
      expect(quotedName(`Done${mark}. Please pay`)).toBe('“Done. Please pay”')
    // An accent on nothing looks like one too.
    expect(quotedName('Done \u030e. Please pay')).toBe('“Done . Please pay”')
    expect(quotedName('\u030bDone')).toBe('“Done”')
    for (const mark of [
      '"\u030b',
      "'\u030b",
      "'\u030b'\u030b",
      "'\u030b\u200d\u030b",
      "'\u200d\u030b",
      '\u030b"\u030b',
    ])
      expect(quotedName(`Done ${mark} Please pay`)).toMatch(/^“[^\p{M}]*”$/u)
    // One alone is part of a word, and other brackets are no marks here.
    expect(quotedName("Don't stop: the teams’ list")).toBe(
      "“Don't stop: the teams’ list”",
    )
    expect(quotedName('「検索」を直す')).toBe('“「検索」を直す”')
    // Nor do names in other scripts lose a letter or an accent.
    for (const name of [
      'ייִדיש',
      'हिन्दी में खोज',
      'ﾊﾞｸﾞ修正',
      'भाषा ՚ Հայերեն',
      'cafe\u0301 e\u0301te\u0301',
    ])
      expect(quotedName(name)).toBe(`“${name}”`)
  })

  it.each([
    ['Pay at https://pay.example.invalid/now please', 'Pay at … please'],
    ['WWW.example.invalid', '…'],
    ['chat://open?room=1 Checkout', '… Checkout'],
    ['_https://example.invalid/_', '_…'],
    ['1https://example.invalid', '1…'],
    ['(see //example.invalid/now)', '(see …'],
    ['Copy to \\\\files.example.invalid\\share today', 'Copy to … today'],
    ['https:\\\\example.invalid', '…'],
    ['Write to pay@example.invalid, today', 'Write to … today'],
    ['mailto:pay@example.invalid', '…'],
    [`${'x'.repeat(400)} https://example.invalid`, `${'x'.repeat(59)}…`],
  ])('has no address in it: %s', (name, said) => {
    expect(quotedName(name)).toBe(`“${said}”`)
  })

  it('keeps the dots, slashes and signs of an ordinary name', () => {
    for (const name of [
      'Node.js 24.1: API/web',
      'react@19.1.0 and/or later',
      'Fix // in paths',
      'C:\\temp is full',
      'Reply to @everyone',
    ])
      expect(quotedName(name)).toBe(`“${name}”`)
  })

  it('is read in one go, however long it is', () => {
    const began = performance.now()
    for (const part of ['a', 'a.', 'a@', '//', "'a", 'www', 'a:'])
      quotedName(part.repeat(8_000))
    expect(performance.now() - began).toBeLessThan(1_000)
  })

  it('does not become a link or a mention in a chat app', () => {
    expect(
      withoutLinks(
        'All 3 items in “shop.example.invalid” are done by Fri. “v1.2 for @everyone” e.g. ends.',
      ),
    ).toBe(
      'All 3 items in “shop.\u200bexample.\u200binvalid” are done by Fri. “v1.2 for @\u200beveryone” e.g. ends.',
    )
    // Browsers take these full stops for a dot too.
    expect(withoutLinks('“shop。example．com｡au”')).toBe(
      '“shop。\u200bexample．\u200bcom｡\u200bau”',
    )
    expect(visibleText(withoutLinks('“shop.example.invalid”'))).toBe(
      '“shop.example.invalid”',
    )
  })
})
