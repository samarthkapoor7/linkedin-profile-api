# LinkedIn Profile API

A small HTTPS API that returns structured JSON (name, headline, experience, education,
skills, etc.) for a LinkedIn profile.

## What this does, and how

There's no official LinkedIn API for "look up any public profile by URL" - OAuth
("Sign in with LinkedIn") only ever returns the profile of whoever just logged in, and
the Partner/Marketing APIs require a business relationship with LinkedIn.

The technique open-source projects like `linkedin-api` use instead is to call
LinkedIn's internal **Voyager API** - the same endpoints its web client uses -
authenticated with a browser session cookie (`li_at`). This isn't a supported
integration: it's against LinkedIn's ToS, and LinkedIn actively bans accounts sending
non-browser Voyager traffic.

Given that, this project ships two paths:

- **`POST /v1/profile`** - accepts any `linkedin.com/in/...` URL, returns structured
  JSON. By default (`LIVE_MODE=false`) this is served from fixture data, not a live
  scrape - no LinkedIn traffic. Setting `LIVE_MODE=true` (with a real `LINKEDIN_LI_AT`)
  switches it to the real Voyager client in `linkedinClient.ts` - written and
  documented, but off unless deliberately enabled.
- **`GET /auth/linkedin` → `GET /v1/profile/me`** - a real, live "Sign in with
  LinkedIn" OAuth flow. Fully ToS-compliant, but only ever returns the logged-in
  user's own profile, not arbitrary URLs.

## Reverse-engineering findings

While investigating the Voyager approach, I captured live traffic from a logged-in
session:

- `voyager/api/me` is still live, standard JSON, authenticated via the `li_at` cookie
  plus a `csrf-token` header matching the session's `JSESSIONID` - confirms the auth
  pattern older Voyager scrapers use.
- Profile pages themselves, though, no longer seem to hit the classic
  `voyager/api/identity/profiles/{id}/profileView` REST endpoint. They instead fire
  requests like `flagship-web/rsc-action/actions/server-request?sduiid=...profile.fetch`,
  returning a **React Server Components flight-stream** - numbered component
  references and hashed chunk IDs, not flat profile JSON. Extracting fields from that
  would need an RSC flight-protocol decoder, out of scope here.

`linkedinClient.ts`'s Voyager path reflects this: auth headers are confirmed correct
against live traffic, but the endpoint it targets may no longer return usable data -
it's a documented best-effort implementation, not a verified-working scraper.

## API

```bash
curl -X POST http://localhost:3000/v1/profile \
  -H "Content-Type: application/json" \
  -d '{"url": "https://www.linkedin.com/in/jane-doe"}'
```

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
      "school": "UC Berkeley",
      "degree": "B.S.",
      "fieldOfStudy": "Computer Science",
      "startDate": "2015",
      "endDate": "2019"
    }
  ],
  "skills": ["TypeScript", "Node.js", "Kubernetes"],
  "certifications": [
    {
      "name": "AWS Certified Solutions Architect",
      "issuer": "Amazon Web Services",
      "issueDate": "2023-05"
    }
  ],
  "languages": ["English", "Spanish"]
}
```

With `LIVE_MODE=false` (default), only fixture profiles in `backend/tests/fixtures/`
are servable - try `https://www.linkedin.com/in/jane-doe`.

Errors share a shape: `{ "error": { "code": "...", "message": "..." } }`.

| Status | Code                | Meaning                                            |
| ------ | ------------------- | -------------------------------------------------- |
| 400    | `INVALID_URL`       | `url` missing or not a `linkedin.com/in/...` URL   |
| 404    | `PROFILE_NOT_FOUND` | No such profile (or fixture)                       |
| 403    | `PROFILE_PRIVATE`   | Profile exists but is private/limited              |
| 401    | `SESSION_EXPIRED`   | (Live mode) `li_at` session rejected - refresh it  |
| 429    | `RATE_LIMITED`      | (Live mode) LinkedIn is rate-limiting this session |
| 502    | `UPSTREAM_ERROR`    | Unexpected upstream failure                        |

Successful responses are cached in-memory per URL for 30 minutes (`CACHE_TTL_MS`).

`GET /auth/linkedin` starts the OAuth flow; `GET /v1/profile/me` returns the logged-in
user's own profile afterward.

## Setup

```bash
cd backend
npm install
cp .env.example .env
npm run dev   # http://localhost:3000
```

No LinkedIn credentials are required by default. To enable OAuth, create an app at
<https://www.linkedin.com/developers/apps>, add
`http://localhost:3000/auth/linkedin/callback` as a redirect URL, request the
`openid profile email` scopes, and put the Client ID/Secret in `.env`.

To enable the Voyager path (`LIVE_MODE=true`) - only if you accept the risk in
[Known limitations](#known-limitations) - log into LinkedIn, open DevTools →
Application → Cookies → `linkedin.com`, copy the `li_at` value into
`LINKEDIN_LI_AT`. Treat it like a password: never commit it or paste it anywhere.
Use a throwaway account, not your primary one.

**Frontend (optional demo UI):**

```bash
cd frontend
npm install
npm run dev   # http://localhost:5173
```

A single page: paste a profile URL, fetch, see the JSON.

**Tests:** `cd backend && npm test` - covers the parser against fixture data, no live
calls.

## Known limitations

- The Voyager path uses an undocumented internal API and is against LinkedIn's ToS -
  included to demonstrate the reverse-engineering approach, not for production use.
- That endpoint may no longer return usable data - see
  [Reverse-engineering findings](#reverse-engineering-findings).
- `li_at` session cookies expire periodically; when rejected, the API returns
  `SESSION_EXPIRED`.
- Private/limited profiles won't return full data.
- The OAuth path can only return the logged-in user's own profile, by design.
- No database, queue, or persistent cache - in-memory cache resets on restart.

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
    types/schema.ts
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
