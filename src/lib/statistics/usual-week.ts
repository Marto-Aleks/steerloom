/*
 * How many items a team finishes in a usual week. The weekly status says it,
 * and "fewer items finished lately" is given as a reason only where the last
 * weeks lie below it, so that no message contradicts itself.
 */

const WEEK = 7 * 86_400_000
/** A usual week is read from up to eight earlier ones, and at least six. */
const WEEKS_READ = 8
const WEEKS_NEEDED = 6
/** What has lasted longer than this is no longer "lately". */
const WEEKS_LATELY = 4

/**
 * How many finish in a week, without the best and the worst of the weeks
 * before a moment. A week before the first finished item is not a week in
 * which nothing finished: the team may not have started yet.
 */
export function usualWeek(
  exits: number[],
  before: number,
): { low: number; high: number } | undefined {
  const from = exits.reduce(
    (first, time) => Math.min(first, time),
    Number.POSITIVE_INFINITY,
  )
  const counts: number[] = []
  for (let week = 0; week < WEEKS_READ; week += 1) {
    const end = before - week * WEEK
    if (end - WEEK < from) break
    counts.push(finishedBetween(exits, end - WEEK, end))
  }
  if (counts.length < WEEKS_NEEDED) return undefined
  counts.sort((left, right) => left - right)
  return { low: counts[1]!, high: counts.at(-2)! }
}

/**
 * Whether fewer or more items finished lately, as anyone can see it: the last
 * week, or each of the last few, lies outside of a usual week before them.
 * The pace of the forecast alone does not show it. That is the average of
 * eight weeks, and it also falls when a strong week of two months ago is no
 * longer among them.
 */
export function finishedLately(
  exits: number[],
  now: number,
): 'fewer' | 'more' | undefined {
  const lately: number[] = []
  while (lately.length < WEEKS_LATELY) {
    const end = now - lately.length * WEEK
    lately.push(
      finishedBetween(exits, end - WEEK, lately.length ? end : Infinity),
    )
    const usual = usualWeek(exits, end - WEEK)
    if (!usual) return undefined
    if (lately.every((count) => count < usual.low)) return 'fewer'
    if (lately.every((count) => count > usual.high)) return 'more'
  }
  return undefined
}

/** From one moment up to another, the end not included. */
const finishedBetween = (exits: number[], from: number, to: number) =>
  exits.filter((time) => time >= from && time < to).length
