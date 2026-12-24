/*
 * The half of a session that belongs to Steerloom's own page.
 *
 * On a person's own computer Steerloom answers at 127.0.0.1, and a browser
 * sends a cookie for 127.0.0.1 to every program that listens there, on any
 * port. So the session cookie alone opens nothing: each request also shows
 * this key. The browser keeps it for this page's own address, port included,
 * and gives it to no other. The key opens nothing without the cookie either.
 *
 * The server hands it over once, when a session opens
 * (server/workspace/page-key.ts), and the page keeps it (page-key-store.ts).
 * The hosted site has no such key.
 */
export const PAGE_KEY_HEADER = 'X-Steerloom-Page'
export const PAGE_KEY_ITEM = 'steerloom:page-key'
