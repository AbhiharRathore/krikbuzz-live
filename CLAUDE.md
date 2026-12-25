# Krikbuzz Live

A live cricket match centre. `docs/PLAN.md` is the plan. It is private: git ignores it, so never commit it or quote it in other files. Before a task, read §0–§3 once, then only the section the task points to. `docs/DECISIONS.md` settles ambiguities. If neither does, stop and ask.

## Commands

```bash
docker compose up -d    # local Postgres; the tests need it
npm run migrate         # tables, demo match, admin, demo fan
npm run build           # the web page, served by the server
npm run dev             # http://localhost:3000
npm run dev:web         # http://localhost:5173, for work on the page; needs npm run dev
npm test
npm run lint            # ESLint, Prettier and tsc
npm run verify:live -- <url>    # checks a running server against the API contract
npm run eval            # asks the real AI and writes docs/EVALS.md; needs LLM_* in .env, 15 minutes
```

## Workflow

1. One task at a time, in the order of PLAN §10. Stop after each one until I say "next".
2. Write the failing test first for everything in PLAN §4.1, §6 and §7.
3. Before committing: `npm test` and `npm run lint` pass, and `docs/AI_NOTES.md` has an entry.
4. One task = one commit: the message listed in the plan, plus 1–3 lines on what and why. Real bug fixes get their own `fix(scope): …` commit. Never squash, rewrite or backdate.
5. Do not deploy unless the task says to.

## Rules

- Build only what the task asks for. Prefer the version that can be explained in one sentence.
- Code budget: about 4,100 lines of server code and 4,100 of web code (1,300 of them for the 3D ground), without tests. If a task grows past its share, stop and say so.
- TypeScript `strict`. No `any` without a comment explaining why. Files under ~250 lines, one responsibility each.
- Plain WebSockets (`ws`), never Socket.IO.
- Never change the paths, field names or status codes in PLAN §3.
- Check order on protected routes: auth (401) → role (403) → match exists (404) → body (400) → rate limit (429) → business rules (409/422).
- Every error is `{ "error": "<code>", "message": "<human text>" }`, including broken JSON and unknown `/api` paths.
- `seq` is a JSON number. Postgres returns BIGINT as a string, so `db/pool.ts` parses it; cast sums with `::int`.
- No secrets in git or in logs. Every env var is in `.env.example` with a comment.
- Never fetch, read or copy code from other Krikbuzz repositories.

## Written by hand, without AI

`packages/shared/src/buckets.ts`: I will rewrite it myself. Review it if asked, but never write or edit it.
