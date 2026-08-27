# LinkedIn Profile API

A small HTTPS API that returns structured JSON (name, headline, experience, education,
skills, etc.) for a LinkedIn profile URL.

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

`POST /v1/profile` takes any `linkedin.com/in/...` URL and returns it as JSON, calling
Voyager under the hood with the session cookie in `LINKEDIN_LI_AT`.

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
  flight-stream decoder first.

`linkedinClient.ts` calls the classic `profileView` endpoint - auth headers match what
I saw in the real request - but per the above, that endpoint may be stale for current
profile pages. Documented here rather than pretending it's guaranteed to work.

## API

```bash
curl -X POST http://localhost:3000/v1/profile \
  -H "Content-Type: application/json" \
  -d '{"url": "https://www.linkedin.com/in/someone"}'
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

Errors share a shape: `{ "error": { "code": "...", "message": "..." } }`.

| Status | Code                | Meaning                                       |
| ------ | ------------------- | ---------------------------------------------- |
| 400    | `INVALID_URL`       | `url` missing or not a `linkedin.com/in/...` URL |
| 404    | `PROFILE_NOT_FOUND` | No such profile                                |
| 403    | `PROFILE_PRIVATE`   | Profile exists but is private/limited          |
| 401    | `SESSION_EXPIRED`   | `li_at` session rejected - refresh it          |
| 429    | `RATE_LIMITED`      | LinkedIn is rate-limiting this session         |
| 502    | `UPSTREAM_ERROR`    | Unexpected upstream failure                    |

Successful responses are cached in-memory per URL for 30 minutes (`CACHE_TTL_MS`), so
repeat lookups don't re-hit LinkedIn. Outbound requests to LinkedIn are also capped to
a small number of concurrent calls with a randomized delay between them
(`MAX_CONCURRENT_REQUESTS`, `MIN_DELAY_MS`, `MAX_DELAY_MS`), to keep traffic from
looking automated and protect the account behind `LINKEDIN_LI_AT`.

## Setup

```bash
cd backend
npm install
cp .env.example .env
```

Get your `li_at` cookie: log into LinkedIn in your browser, open DevTools →
Application (or Storage) → Cookies → `linkedin.com`, copy the value of the `li_at`
cookie into `.env` as `LINKEDIN_LI_AT`. Treat it like a password - never commit it or
paste it anywhere outside your own `.env`.

```bash
npm run dev   # http://localhost:3000
```

## Known limitations

- Uses an undocumented internal API and is against LinkedIn's Terms of Service - built
  for this exercise, not something to run continuously in production.
- The `profileView` endpoint this project targets may no longer return usable data on
  current LinkedIn - see [Reverse-engineering notes](#reverse-engineering-notes).
- `li_at` session cookies expire periodically; when rejected, the API returns
  `SESSION_EXPIRED` and you'll need a fresh cookie value.
- Private/limited profiles won't return full data.
- No database, queue, or persistent cache - the in-memory cache resets on restart.

## Project structure

```
backend/
  src/
    server.ts                     # Express app entrypoint
    routes/profile.ts             # POST /v1/profile
    services/linkedinClient.ts    # Voyager auth + request + response mapping
    services/parser.ts            # raw data -> response schema, normalization
    types/schema.ts
    middleware/cache.ts           # in-memory TTL cache
    middleware/rateLimiter.ts     # concurrency cap + randomized delay
    config/env.ts
  .env.example
frontend/                         # optional demo UI (React + Vite)
  src/App.tsx
README.md
.gitignore
```
