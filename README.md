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

The lockfile must be generated and checked in before enabling frozen installs or deploying. The current foundation includes health/readiness routes, environment validation, request IDs, security headers, CORS, body limits and a native MongoDB connection. Better Auth, rate limiting, Gemini BYOK, interview execution and ranking are not implemented yet. Ranked interviews must remain unavailable until trusted evaluation and isolated execution are verified.

Frontend: https://github.com/TheRaj200/Ai-Interviewer-frontend
