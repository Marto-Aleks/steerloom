import {
  PAGE_KEY_HEADER,
  PAGE_KEY_ITEM,
} from '../../src/lib/workspace/page-key'

/*
 * For tests: what a browser holds once an answer opened a session, as the
 * headers Steerloom's own page then sends. The cookie comes with the answer.
 * The page key is in the page that follows a start or a Google sign-in, and
 * beside the session when an account signs in.
 */
export type Held = Record<string, string>

const KEY = new RegExp(`(?:"${PAGE_KEY_ITEM}",|"pageKey":)"([0-9a-f]{64})"`)

export async function heldAfter(response: Response): Promise<Held> {
  const cookie = response.headers
    .getSetCookie()
    .map((each) => each.split(';')[0]!)
    .find((each) => each.startsWith('flowlens_session='))
  const key = KEY.exec(await response.clone().text())?.[1]
  return {
    ...(cookie ? { Cookie: cookie } : {}),
    ...(key ? { [PAGE_KEY_HEADER]: key } : {}),
  }
}
