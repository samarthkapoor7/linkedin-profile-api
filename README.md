# LinkedIn Profile API

A small HTTPS API that returns structured JSON (name, headline, experience, education,
skills, etc.) for a LinkedIn profile. Built as a take-home exercise focused on
reverse-engineering an undocumented API and making sensible calls about how to do that
safely.

## What this does, and how

There is no official LinkedIn API for "look up any public profile by URL." LinkedIn's
self-serve OAuth ("Sign in with LinkedIn") only ever returns the profile of whoever just
authorized the app - not arbitrary profiles - and the Partner/Marketing APIs require a
business relationship with LinkedIn and don't cover this use case either.

The technique used by open-source projects like `linkedin-api` to get around this is to
call LinkedIn's own internal **Voyager API** - the same endpoints LinkedIn's web client
uses to render your feed and profile pages - authenticated with a browser session cookie
(`li_at`) instead of a username/password. This is not a supported integration path: it's
against LinkedIn's Terms of Service, and LinkedIn actively detects and bans accounts that
send Voyager traffic that doesn't look like a real browser.

Given that, this project ships **two separate paths**, and only one of them talks to
LinkedIn automatically:

| Path | Route | What it does | Risk |
|---|---|---|---|
| **OAuth (live)** | `GET /auth/linkedin` → `GET /v1/profile/me` | Real "Sign in with LinkedIn" flow. Returns the logged-in user's *own* real profile via LinkedIn's official OpenID Connect endpoint. | None - fully ToS-compliant. |
| **Fixture-backed lookup (live, demo data)** | `POST /v1/profile` | Accepts any `linkedin.com/in/...` URL and returns structured JSON for that profile, served from realistic fixture data (`backend/tests/fixtures/`), not a live scrape. | None - no LinkedIn calls happen. |
| **Voyager (reverse-engineered, disabled by default)** | same `POST /v1/profile` route | Would call LinkedIn's internal Voyager API using a session cookie, the same technique `linkedin-api`-style scrapers use. Fully coded (`backend/src/services/linkedinClient.ts`), but gated behind `LIVE_MODE=true` and **off unless you deliberately enable it**. | Real - see [Known limitations](#known-limitations) and [Reverse-engineering findings](#reverse-engineering-findings). |

The deployed/demo URL for this project runs with `LIVE_MODE=false`. Nothing it does by
default sends automated traffic to LinkedIn or uses a stored session cookie.

## Reverse-engineering findings

Part of this exercise was investigating how the Voyager approach actually works today.
Using a real browser session and DevTools' Network tab, here's what I found:

- The `voyager/api/me` endpoint (current-user identity) is still live and returns
  standard REST-ish JSON, authenticated via the `li_at` cookie plus a `csrf-token`
  header that must match the session's `JSESSIONID`. This confirmed the auth pattern
  older Voyager scrapers document.
- However, **profile pages themselves no longer appear to hit the classic
  `voyager/api/identity/profiles/{id}/profileView` REST endpoint** that
  `linkedin-api`-style libraries target. Instead, navigating to a profile page fires
  requests like `flagship-web/rsc-action/actions/server-request?sduiid=com.linkedin.sdui.requests.profile.fetch...`,
  which return a **React Server Components (RSC) flight-stream** payload - numbered
  component references and hashed client-chunk IDs, not a flat JSON object with
  profile fields.
- Properly extracting profile data from that stream would require implementing an RSC
  flight-protocol decoder to resolve the component tree and locate wherever the actual
  text content is passed as props - a meaningfully larger task than parsing a REST
  response, and out of scope for this exercise.

`backend/src/services/linkedinClient.ts` is kept as a documented, best-effort
implementation of the classic Voyager approach - the auth header construction is
confirmed correct against a live request, but the endpoint it targets may no longer
return usable data. It's included to show the approach and the investigation, not
presented as a verified-working scraper against current LinkedIn.

## API docs

### `POST /v1/profile`

Request:

```bash
curl -X POST http://localhost:3000/v1/profile \
  -H "Content-Type: application/json" \
  -d '{"url": "https://www.linkedin.com/in/jane-doe"}'
```

Response (`200 OK`):

```json
{
  "name": "Jane Doe",
  "headline": "Senior Software Engineer at Acme Corp",
  "location": "San Francisco, California, United States",
  "about": "Backend engineer focused on distributed systems and developer tooling.",
  "profileImageUrl": "https://media.licdn.com/dms/image/placeholder/jane-doe.jpg",
  "experience": [
    {
      "title": "Senior Software Engineer",
      "company": "Acme Corp",
      "location": "San Francisco, CA",
      "startDate": "2022-03",
      "endDate": null,
      "description": "Leading the platform infrastructure team."
    }
  ],
  "education": [
    {
      "school": "University of California, Berkeley",
      "degree": "B.S.",
      "fieldOfStudy": "Computer Science",
      "startDate": "2015",
      "endDate": "2019"
    }
  ],
  "skills": ["TypeScript", "Node.js", "Kubernetes"],
  "certifications": [
    { "name": "AWS Certified Solutions Architect", "issuer": "Amazon Web Services", "issueDate": "2023-05" }
  ],
  "languages": ["English", "Spanish"]
}
```

With `LIVE_MODE=false` (the default), only profiles with a matching fixture in
`backend/tests/fixtures/` are servable - try
`https://www.linkedin.com/in/jane-doe`. Any other URL returns `PROFILE_NOT_FOUND`.

Error responses share a shape:

```json
{ "error": { "code": "SESSION_EXPIRED", "message": "..." } }
```

| HTTP status | `code` | Meaning |
|---|---|---|
| 400 | `INVALID_URL` | The `url` field is missing or isn't a `linkedin.com/in/...` URL. |
| 404 | `PROFILE_NOT_FOUND` | No such profile (or, in fixture mode, no fixture for that URL). |
| 403 | `PROFILE_PRIVATE` | Profile exists but is private/limited - not fully accessible. |
| 401 | `SESSION_EXPIRED` | (Live mode only) The `li_at` session was rejected. Refresh `LINKEDIN_LI_AT`. |
| 429 | `RATE_LIMITED` | (Live mode only) LinkedIn is rate-limiting this session. |
| 502 | `UPSTREAM_ERROR` | Unexpected upstream failure. |

Successful responses are cached in-memory per URL for 30 minutes
(`CACHE_TTL_MS`), so repeat lookups don't re-hit the data source.

### `GET /auth/linkedin` and `GET /v1/profile/me`

Real, live OAuth flow. Visit `/auth/linkedin` in a browser to sign in with LinkedIn;
you'll be redirected back and `/v1/profile/me` will return your own profile (name,
picture) via LinkedIn's official OpenID Connect `userinfo` endpoint. This path only
ever returns the logged-in user's own data - it cannot look up other profiles.

## Setup

### Backend

```bash
cd backend
npm install
cp .env.example .env
npm run dev   # http://localhost:3000
```

By default (`LIVE_MODE=false`), no LinkedIn credentials are required - the fixture path
and OAuth path (once configured) both work out of the box.

**To enable the OAuth ("Sign in with LinkedIn") path:**

1. Create an app at <https://www.linkedin.com/developers/apps>.
2. Under "Auth", add `http://localhost:3000/auth/linkedin/callback` as an authorized
   redirect URL, and request the `openid`, `profile`, and `email` scopes (under
   "Sign In with LinkedIn using OpenID Connect").
3. Copy the Client ID and Client Secret into `.env` as `LINKEDIN_CLIENT_ID` /
   `LINKEDIN_CLIENT_SECRET`.

**To enable the Voyager (reverse-engineered) path** - only if you understand and accept
the risk described in [Known limitations](#known-limitations):

1. Log into LinkedIn in your browser.
2. Open DevTools → Application (or Storage) tab → Cookies → `https://www.linkedin.com`.
3. Find the cookie named `li_at` and copy its value.
4. Put it in `.env` as `LINKEDIN_LI_AT`, and set `LIVE_MODE=true`.
5. **Strongly recommended:** use a secondary/throwaway LinkedIn account for this, not
   your primary one - see [Known limitations](#known-limitations).

The value is a live session credential - treat it like a password. Never commit it,
never paste it into a chat/issue/log, and rotate it (log out of that session) if it's
ever exposed.

### Frontend (optional demo UI)

```bash
cd frontend
npm install
npm run dev   # http://localhost:5173, proxies /v1 and /auth to :3000
```

A single page: paste a profile URL, hit fetch, see the JSON. Requires the backend
running locally on port 3000 (or update the proxy target in `vite.config.ts`).

### Tests

```bash
cd backend
npm test
```

Unit tests cover the parsing/normalization logic (`services/parser.ts`) against fixture
JSON and HTML - no live calls are made in tests.

## Deployment

**Backend** deploys to [Render](https://render.com)'s free tier directly from GitHub -
no Dockerfile needed, Render auto-detects Node.js from `package.json`.

1. Push this repo to GitHub.
2. In Render, "New +" → "Web Service" → connect the repo, root directory `backend`.
3. Build command: `npm install && npm run build`. Start command: `npm start`.
4. Add the env vars from `.env.example` under "Environment" (leave `LIVE_MODE=false`
   unless you've deliberately decided otherwise).
5. Deploy. Render gives you a free `https://<name>.onrender.com` URL.

Note: Render's free tier sleeps after 15 minutes of inactivity and cold-starts (a few
seconds' delay) on the next request - expected behavior, not a bug, if a reviewer hits
it after it's been idle.

**Frontend**, if you want it deployed too, is a static Vite build - the least setup is
serving it from the same host as the backend (`vite build`, then serve `frontend/dist`
as static files from Express), rather than standing up a separate Vercel/Netlify
project. If you do want it separate, `vite build` + any static host works, pointed at
the backend's deployed URL via an env var.

## Known limitations

- **This relies on techniques outside LinkedIn's supported API surface.** The
  Voyager-based path (disabled by default) uses an undocumented internal API and is
  against LinkedIn's Terms of Service. It exists here to demonstrate the
  reverse-engineering approach, not as something intended to run continuously in
  production.
- **The Voyager endpoint this project targets may no longer return usable data.** Live
  investigation during this project found LinkedIn has likely migrated profile-page
  rendering to a server-driven UI / RSC response format - see
  [Reverse-engineering findings](#reverse-engineering-findings).
- **If you do enable `LIVE_MODE`, use a secondary account.** Sending non-browser
  traffic to Voyager risks that account being flagged or banned - don't use an account
  you depend on.
- **`li_at` session cookies expire periodically** (LinkedIn rotates them). When the
  session is rejected, `POST /v1/profile` returns `SESSION_EXPIRED` with a message
  telling you to refresh `LINKEDIN_LI_AT`.
- **Private or limited profiles won't return full data** regardless of path - LinkedIn
  restricts what's visible to non-connections.
- **The OAuth path can only ever return the logged-in user's own profile** - by design,
  official LinkedIn OAuth does not support looking up arbitrary third-party profiles.
- **No database, queue, or persistent cache** - the in-memory TTL cache resets on
  restart. This was a deliberate scope decision, not an oversight; the take-home didn't
  call for persistence.

## Project structure

```
backend/
  src/
    server.ts                     # Express app entrypoint
    routes/profile.ts             # POST /v1/profile
    routes/auth.ts                # OAuth login + /v1/profile/me
    services/linkedinClient.ts    # fixture path + gated Voyager path
    services/linkedinOAuth.ts     # Sign in with LinkedIn (OpenID Connect)
    services/parser.ts            # raw data -> response schema, normalization
    types/schema.ts                # response + error types
    middleware/cache.ts           # in-memory TTL cache
    middleware/rateLimiter.ts     # concurrency cap + randomized delay
    config/env.ts
  tests/
    parser.test.ts
    fixtures/
  .env.example
frontend/                         # optional demo UI (React + Vite)
  src/App.tsx
README.md
LICENSE
.gitignore
```
