# LinkedIn Profile API

A small HTTPS API that returns structured JSON (name, headline, experience, education,
skills, etc.) for a LinkedIn profile.

## What this does, and how

LinkedIn doesn't have a real API for "look up any public profile by URL." OAuth
("Sign in with LinkedIn") only gives you the profile of whoever just logged in. The
Partner/Marketing APIs need a business relationship with LinkedIn and don't cover this
either.

So the only way to actually do this is what `linkedin-api` and similar projects do:
call LinkedIn's internal Voyager API directly - the same endpoints its own web client
uses - using a browser session cookie (`li_at`) instead of a real login. Not a
supported integration, it's against LinkedIn's ToS, and LinkedIn bans accounts that
send Voyager traffic that doesn't look like a browser.

Two paths here:

- **`POST /v1/profile`** - takes any `linkedin.com/in/...` URL, returns the JSON.
  Default (`LIVE_MODE=false`) serves fixture data, no LinkedIn traffic at all. Flip
  `LIVE_MODE=true` and set a real `LINKEDIN_LI_AT` and it uses the actual Voyager
  client in `linkedinClient.ts` - it's off by default on purpose.
- **`GET /auth/linkedin` → `GET /v1/profile/me`** - real OAuth login, fully within
  ToS. Only gets you your own profile though, not arbitrary URLs.

## Reverse-engineering notes

Poked around with DevTools open on a logged-in session to see what's actually going on
under the hood:

- `voyager/api/me` still works, plain JSON, needs `li_at` cookie + a `csrf-token`
  header that matches the session's `JSESSIONID`. Matches what the older scraper
  writeups describe.
- Profile pages are a different story now. Loading one doesn't hit the old
  `voyager/api/identity/profiles/{id}/profileView` REST endpoint the classic scrapers
  target - instead it fires something like
  `flagship-web/rsc-action/actions/server-request?sduiid=...profile.fetch`, which comes
  back as a React Server Components flight-stream (numbered refs + hashed chunk IDs),
  not plain profile JSON. Pulling actual fields out of that means writing an RSC
  flight-stream decoder first - bigger job than this exercise called for.

`linkedinClient.ts` still has the Voyager path written out - auth headers match what I
saw in the real request - but the endpoint it hits is probably stale given the above.
Leaving it in as-is rather than pretending it's confirmed working.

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
.gitignore
```
