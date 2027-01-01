/* The website's pages, in one place, so that a button is moved in one line. */
export const HOME = '/?hosted=1'
export const SIGN_IN = '/?hosted=1&page=signin'
export const SIGN_UP = '/?hosted=1&page=signup'
export const LOCAL_SETUP = '/?hosted=1&page=local'
export const DEMO = '/?hosted=1&demo=1'

/**
 * Where every "Get started" leads: Steerloom on the person's own computer,
 * which needs no account. SIGN_UP would lead them to a hosted account.
 */
export const GET_STARTED = LOCAL_SETUP

export const SOURCE = 'https://github.com/Marto-Aleks/steerloom'
/** What an IT department asks before it lets a program in. */
export const IT_FACTS = `${SOURCE}/blob/main/docs/software-request.md`
