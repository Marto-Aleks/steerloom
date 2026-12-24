/*
 * Text a briefing can show. A board, a stage or a sprint is named by whoever
 * set it up, and a name can hold characters that show nothing: they can hide
 * words that a terminal or an AI assistant still takes in, or turn the
 * reading direction around. None of them reaches a briefing, copied from the
 * page or printed by `steerloom brief`.
 */

/** Control characters except the line break, and other kinds of line break. */
const BLANK = /[^\P{Cc}\n]|[\p{Zl}\p{Zp}]/gu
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
