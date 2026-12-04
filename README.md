# AI Interviewer Backend

Hono API for interview preparation and AI-led interviews.

## Local setup

Use Node.js 24 and pnpm 10. Copy `.env.example` to `.env`, set the MongoDB connection and frontend origin, then run:

```sh
pnpm install
pnpm dev
pnpm test
pnpm build
```

The lockfile must be generated and checked in before enabling frozen installs or deploying. The current foundation includes health/readiness routes, environment validation, request IDs, security headers, CORS, body limits and a native MongoDB connection. Better Auth handles Google OAuth and sessions at `/api/auth/*`. `/api/v1/me` returns the authenticated profile. General API rate limiting, admin routes, Gemini BYOK, interview execution and ranking are not implemented yet. Ranked interviews must remain unavailable until trusted evaluation and isolated execution are verified.

Frontend: https://github.com/TheRaj200/Ai-Interviewer-frontend

## Google OAuth

Set `BETTER_AUTH_SECRET` to a random secret of at least 32 characters. Set `BETTER_AUTH_URL` to the public API origin and configure Google OAuth credentials. Register `<backend-origin>/api/auth/callback/google` as the redirect URI. Production frontend and API should share a registrable domain (or use a same-origin proxy) for reliable cookie sessions. Do not commit secrets. Live OAuth and database integration still require verification.
