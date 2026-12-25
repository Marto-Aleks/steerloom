/*
 * Text a briefing can show. A board, a stage or a sprint is named by whoever
 * set it up, and a name can hold characters that show nothing: they can hide
 * words that a terminal or an AI assistant still takes in, or turn the
 * reading direction around. None of them reaches a briefing, copied from the
 * page or printed by `steerloom brief`.
 */

/**
 * Control characters except the line break, other kinds of line break, and two
 * signs that are drawn as nothing: an empty Braille cell, an empty note.
 */
const BLANK = /[^\P{Cc}\n]|[\p{Zl}\p{Zp}\u2800\u{1d159}]/gu
/** Everything else that shows nothing. */
const HIDDEN = /[\p{Cf}\p{Cs}\p{Default_Ignorable_Code_Point}]/u
const JOINABLE = /[\p{L}\p{M}\p{Extended_Pictographic}\p{Emoji_Modifier}]/u

/**
 * Some scripts and most newer emoji are written with a joiner, and an emoji's
 * colour with a selector. Those stay, one between two characters that show.
 */
function belongs(character: string, before: string, after: string): boolean {
  if (character === '\ufe0f') return /\p{Emoji}/u.test(before)
  if (character !== '\u200c' && character !== '\u200d') return false
  return (
    (JOINABLE.test(before) || before === '\ufe0f') &&
    JOINABLE.test(after) &&
    !HIDDEN.test(after)
  )
}

/** The text without what shows nothing. Line breaks stay. */
export function visibleText(text: string): string {
  const characters = [...text.replace(BLANK, ' ')]
  let shown = ''
  let last = ''
  characters.forEach((character, index) => {
    if (
      HIDDEN.test(character) &&
      !belongs(character, last, characters[index + 1] ?? '')
    )
      return
    shown += character
    last = character
  })
  return shown
}

/** A name, kept on one line, so it cannot start a line of its own. */
export const oneLine = (text: string) =>
  visibleText(text).replace(/\s+/g, ' ').trim()

/** A longer name takes over the sentence or the heading it stands in. */
const NAME_LIMIT = 60

/** A name inside a sentence: on one line, and cut when it is very long. */
export function shortName(name: string): string {
  const characters = [...oneLine(name)]
  return characters.length > NAME_LIMIT
    ? `${oneLine(characters.slice(0, NAME_LIMIT - 1).join(''))}…`
    : characters.join('')
}

/**
 * What can pass for the end of a quotation: every double mark, and any marks
 * side by side. One alone stays: "don't", "the teams’ board". With them stand
 * the signs of other scripts that Unicode lists as looking the same, but no
 * letters, and an accent that has no letter under it, or sits on such a mark.
 */
const SINGLE_MARKS =
  "'’‘‚‛‹›＇′‵`´ʹʼʻˊˋ❛❜❟ꞌ׳｀" +
  '\u02bd\u02be\u02bf\u02c8\u02f4\u0374\u0384\u055a\u055d\u07f4\u07f5\u1fbd\u1fbf\u1fef\u1ffd\u1ffe'
const DOUBLE_MARKS = '"“”„‟«»＂″‶‴‷⁗ʺ˝ˮ˵˶״〃❝❞❠〝〞〟⹂🙶🙷🙸\u1cd3\u309b'
const ANY_MARK = `[${SINGLE_MARKS}${DOUBLE_MARKS}]`
/** A joiner stays in a name and shows nothing, so it keeps no marks apart. */
const JOINERS = '\\u200c\\u200d'
const MARKS = new RegExp(
  `${ANY_MARK}(?:[${JOINERS}]*${ANY_MARK})+|[${DOUBLE_MARKS}]`,
  'gu',
)
const LOOSE_ACCENT = new RegExp(
  `(^|\\s|${ANY_MARK})[${JOINERS}]*\\p{M}[\\p{M}${JOINERS}]*`,
  'gu',
)
/** A web, network or mail address, which a chat app turns into a link. */
const ADDRESS =
  /(?:[a-z][a-z\d+.-]{0,30}:)?[\\/]{2}[^\s\\/]\S*|www\.\S*|[^\s@]{1,64}@[^\s@]+\.[a-z]{2,}\S*/gi

/**
 * What someone wrote on the board, in a message to people who do not know it:
 * in quotation marks that it cannot close itself, so what it says never reads
 * as said by the sender, and with "…" in place of an address.
 */
export const quotedName = (name: string) =>
  `“${shortName(
    oneLine(name)
      .replace(LOOSE_ACCENT, '$1')
      .replace(MARKS, '')
      .replace(ADDRESS, '…'),
  )}”`

/**
 * A quotation in a message for a chat app, which makes a link of a word like
 * "shop.example.com" and a mention of "@everyone" by itself: a space that
 * takes no room keeps them apart. It shows nothing, so it is put in last.
 */
export const withoutLinks = (text: string) =>
  text.replace(/“[^”]*”/g, (quotation) =>
    quotation.replace(/[.．。｡@＠](?=\p{L})/gu, '$&\u200b'),
  )
