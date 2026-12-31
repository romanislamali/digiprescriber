# 0005. Server-side sessions, CSRF protection and MFA

- Status: Accepted by the product owner on 2026-12-31; registration, email verification, sign-in, sign-out, sessions, CSRF checks and rate limits are implemented; password reset, re-authentication, rotation, the device list and MFA are not
- Date: 2026-12-31
- Replaces: access tokens and refresh-token rotation in baseline section 4.4, for browsers

## Decision

- The browser holds a random 256-bit token in a `__Host-` cookie that is `Secure`, `HttpOnly` and
  `SameSite=Strict`. The database stores only its SHA-256 hash.
- Doctors sign in with a verified email address. Phone sign-in can be added later.
- Pilot limits are 60 minutes idle and 12 hours absolute. Sessions can be revoked immediately, and rotation
  cannot extend the absolute limit.
- Sensitive account and platform operations need re-authentication within 10 minutes.
- Drafts autosave to the server, so an expired session does not lose saved work.
- MFA is mandatory for all platform staff. It is optional for doctors in the pilot and becomes mandatory
  before broader rollout. TOTP comes first, then passkeys; SMS is never the only second factor.
- Tokens rotate at sign-in and on sensitive account changes, not on a timer.
- State-changing requests need an exact origin match and a JSON body. There is no separate CSRF token.
- Rate limits are stored in PostgreSQL. They count failed attempts in fixed windows, and IPv6 clients by /64
  network. Email and IP addresses in the counters are keyed hashes.
- Passwords use the Argon2id built into Node.js (64 MiB, 2 passes), which needs no extra dependency. At most
  two run at once per process.
- Modules depend on a `Principal`, so other authentication methods can be added later.

## Alternatives

- **Short-lived JWTs with refresh tokens:** avoid a database lookup, but delay revocation and add
  rotation races. We need a database check on each request anyway.
- **Timed rotation:** shortens the life of a stolen token, but needs a grace period for parallel requests.
- **A CSRF token as well:** another layer, with little benefit for a same-origin JSON API.

## Consequences

- The CSRF design relies on browser behaviour, so its assumptions are listed in the architecture document and
  must be tested in Chromium, Firefox and WebKit.
- Losing an authenticator needs a rehearsed, recorded recovery process.
- `pnpm test:e2e` checks cookies, CSRF and the Content Security Policy in real browsers. It does not run in CI yet.
- Safari's engine refuses `Secure` cookies over plain `http`, even on loopback. Local development therefore needs
  Chrome or Firefox; deployed environments use HTTPS.
- Expired sessions and rate-limit rows are not cleaned up yet.
- Every authenticated request reads the session.
- The web application and API must share an origin. Changing that means revisiting CSRF protection.
