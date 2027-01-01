# Accounts, sign-in and sessions

Steerloom has two separate account systems that share the same browser app:

- **Local accounts** on your own machine, stored in `.flowlens/`. Each local
  account owns its own workspace.
- **Supabase accounts** with shared team workspaces, used by the hosted service
  and testable locally at `http://127.0.0.1:5173/?hosted=1`. Setup is in
  [hosted pilot](hosted-pilot.md); production in [launch setup](launch.md).

Local accounts and credentials stay separate from Supabase accounts; choosing
local after hosted sign-in does not synchronize data, and local accounts are not
migrated.

## Local accounts

**The installed app has no sign-in.** Starting it (`steerloom`) creates the
person's workspace on the first start, with no username or password, and opens
an automatic session (see [Local sessions](#local-sessions)). With no session
open, the app shows how to open Steerloom again (`steerloom`, or the icon of a
copy set up before the npm package) and never a sign-in form, as long as no
account on that computer has a password or a Google sign-in
(`opensWith` in `GET /api/auth/providers`, `LocalEntry.tsx`). The page cannot
open a session itself: only a start code, which only the computer account can
read, does.

The sign-in form is for the development server and for workspaces created with
a username and password. It offers Google sign-in and username/password
registration.

**A new account on an installed copy needs an open workspace.** On a computer
shared under one login, the next person opens `/?page=signup` while a
workspace is open and chooses a username and password there. Without a session
the server creates none, whether through the form
(`POST /api/auth/register`) or through a first sign-in with Google. Otherwise
anything that reaches the port could create an account, and the first account
on a new copy is the workspace `steerloom` opens. The development server
creates accounts without a session.

Passwords need at least 12 characters. Each local account owns its own
workspace. Local accounts have no team invitation or password recovery flow.

First-time Google sign-in creates a separate account and then asks for a
workspace name; on an installed copy it creates none, and only an account that
is already linked signs in. To use Google with an existing account, open its
workspace first and choose **Link Google to this account** there.
Subsequent Google sign-ins open the linked workspace. Linking must be explicit:
matching email addresses never merge accounts, and a Google identity already
linked elsewhere cannot be transferred through this flow. Password sign-in
remains available.

## Google sign-in (optional local setup)

Google sign-in uses server-side OpenID Connect authorization code exchange with
PKCE, browser-bound single-use state, nonce, and signature/issuer/audience/expiry
validation. Google login does not connect Jira, Trello, Gmail, or Drive and does
not grant membership of another user's workspace.

1. In Google Cloud / Google Auth Platform, configure the app name as Steerloom
   and configure the consent audience. While testing an External app, add your
   test users as required by Google's console.
2. Create an OAuth client of type **Web application**. Add exactly
   `http://127.0.0.1:5173/api/auth/google/callback` as an authorized redirect
   URI. Hosting is not needed for local development. Do not mix localhost and
   127.0.0.1.
3. Add `STEERLOOM_GOOGLE_CLIENT_ID`, `STEERLOOM_GOOGLE_CLIENT_SECRET`, and
   `STEERLOOM_GOOGLE_REDIRECT_URI` to `.env.local` (see `.env.example`): in the
   repository folder when running from source, in `~/.steerloom` for the npm
   package. Keep the secret out of chat, Git, browser variables, and
   screenshots. Restart Steerloom (the development server, or
   `steerloom stop; steerloom`).
4. On the development server, open `http://127.0.0.1:5173/` and select **Sign in
   with Google**. First-time Google users name a new isolated workspace.
   Returning users retain their dashboards and connections. The development
   port is fixed; if occupied, stop the existing instance instead of silently
   switching ports. On an installed copy, run `steerloom` and link Google from
   the workspace first.

Normal Google sign-in does not force an account chooser and requests only
`openid email`, the information Steerloom actually uses. Explicit account
linking still shows the chooser. Google controls consent, passkeys, security
checks, and notification emails; Steerloom cannot suppress those.

Only Google subject ID and verified email are stored with the local account.
OAuth access/ID tokens are transient on the server and are never persisted or
sent to browser code. The browser receives an HttpOnly Strict application
session and a separate ten-minute HttpOnly Lax login transaction cookie. Logout
ends Steerloom's session, not the Google session. Cancelled/expired attempts
show a recoverable generic error, without displaying provider responses or
tokens.

This implementation remains loopback-only; it does not expose the installation
publicly. The hosted service uses Supabase's Google provider with its own
callback instead; see [hosted pilot](hosted-pilot.md#1-create-the-supabase-project).
Google sign-in itself requires Google network access. If the local Node process
needs an approved network proxy, set `STEERLOOM_GOOGLE_PROXY=http://localhost:3128`
(or your approved proxy URL) and restart Steerloom. This proxy applies only to
Google token/signing-key requests; TLS verification stays enabled. The demo and
password login remain available without Google network access. On a company
computer an administrator can switch sign-in with Google off with the
[policy file](software-request.md#the-policy-file).

Google setup reference:
https://developers.google.com/identity/protocols/oauth2/web-server

## Local sessions

Sessions use an HttpOnly, SameSite=Strict cookie. On the development server
that cookie is the whole session, and it survives a restart.

**On an installed copy the cookie is half of a session.** A browser sends a
cookie for `127.0.0.1` to every program that listens there, on any port, so
another program could be sent it. Each request therefore also shows a page
key, in the `X-Steerloom-Page` header:

- The server works it out from the cookie, with a secret it makes at every
  start and keeps in memory only (`server/workspace/page-key.ts`).
- The page gets it once: in the page that follows a start or a Google sign-in,
  or in the answer to a password sign-in. The browser keeps it in the storage
  of Steerloom's own address, port included, which no other port can read
  (`src/lib/workspace/page-key-store.ts`).
- Neither half opens anything without the other. A request with the cookie
  alone counts as signed out, and leaves the session as it is.
- Another program's page at `127.0.0.1` can set a cookie of the same name, and
  the browser then sends both. The one the page key belongs to counts.

This does not cover a program of another person that takes the port while
Steerloom is stopped. Its page has Steerloom's address, so what it leaves in
the browser there stays. Only a new address at every start would close that;
until then Steerloom is for computers where the others signed in are trusted
([facts for a software request](software-request.md)).

So every session of an installed copy ends when Steerloom stops, and the next
start empties the list. `steerloom` opens a new one; an account with a password
signs in again.

There are two kinds of session:

- **A session started with a password or Google** has an eight-hour absolute
  lifetime, never extended.
- **The automatic session** that starting the installed app opens lasts while
  Steerloom is used: each use moves its end to 30 days ahead (written at most
  once an hour, with the cookie re-sent), and it ends after 30 days without
  use. Its cookie value does not change when it is extended.

Always use the same browser profile and hostname (`127.0.0.1` or `localhost`)
to reuse the application session.

`.flowlens/sessions.json` stores SHA-256 hashes of random session cookies with
user IDs, expiry times and whether the session is automatic, using an atomic
owner-only file. A record that claims more than its kind allows is dropped. It
never stores raw session cookies, page keys, Google tokens, or imported board
data. Logout and session rotation revoke the old session; the store rereads
revocations across server instances. Corrupt or expired records fail closed.

OAuth attempts in progress, including pending Google login attempts, expire on
server restart and must be restarted.

## Supabase accounts and workspaces

Anyone with a verified, active Supabase account (Google sign-in or confirmed
email) can register without approval and create their own workspace. Disabled
accounts remain blocked. New workspaces contain only their creator, and existing
workspaces stay isolated by membership. Optional invitations grant access to a
specific team workspace; users with an invitation or an existing membership can
still create their own workspace.

Email sign-up sends a confirmation link through the project's Supabase email
settings; configure custom SMTP (the built-in sender only reaches members of
the Supabase organisation and allows a few emails per hour). Signing up again
with an already registered address sends nothing, by Supabase design, so the
sign-in card offers **Didn't get the confirmation email? Send it again**. It
gives the same answer for every address, so it cannot reveal who has an
account, and sends at most three links per address every 15 minutes.

Owners/admins manage connections/dashboards; members view shared boards and can
ask the analysis agent. Each provider callback, read, mutation and token refresh
checks workspace membership. Roles, invitations, configuration and migrations
are described in [hosted pilot](hosted-pilot.md). Production session storage is
described in [launch setup](launch.md#4-create-the-render-service).

While the account service does not answer, the sign-in and sign-up pages say
that accounts are paused and show no form
([how the site notices](launch.md#when-the-account-service-is-away)).

Password recovery works by email on the hosted site. Sending invitations
from the app, admin screens, and moving a local account to the hosted site
are not built.
