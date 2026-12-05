# AGENTS.md — AI Interviewer

Read [docs/PROJECT_HANDOFF.md](docs/PROJECT_HANDOFF.md) before substantial work; it contains the project history, architecture, current rules, deployment and remaining roadmap. Read [docs/BOARD_SNAPSHOT.md](docs/BOARD_SNAPSHOT.md) for the original planning board text. The live board is linked there.

- Continue existing architecture; inspect actual files and git status before editing. Coordinate frontend/backend contracts across the two repositories.
- Prioritize fixing reproducible bugs and production verification before new features. Follow confirmed product rules; older board proposals may be superseded.
- No secret values, raw credentials, user-private data, API keys or tokens in repository, logs or client storage. Backend authorization and server-controlled timers are mandatory.
- Practice bank is separate from AI-generated interview questions. No static fallback or admin key fallback for user interviews.
- Do not enable ranking until trusted evidence, verified tests and calibrated difficulty are available. No fabricated scores or analytics.
- Keep admin and user navigation separate. Use centered branded loader for transitions, skeletons only for actual dynamic content, local error recovery and responsive layouts.
- Use pnpm with Node 24. Backend: typecheck, test, build. Frontend: typecheck, build; add regression tests when possible. Verify CI and distinguish actual deployment testing from build checks.
- Use short descriptive commit messages. Report exact changes, verified results and blockers; never imply unrun tests passed. Prefer Hinglish for user-facing explanations.
- Update PROJECT_HANDOFF.md when requirements or implementation status materially change.
