# AI notes

Where AI helped, where I checked it, and where I didn't use it. Written by Claude Code after each task.
Boxes under "To check by hand" start empty; I tick one only after I have done that check myself.

## 21 Dec 2026 — 0.1 Scaffold

- **AI generated:** all of it: npm workspaces, TypeScript, ESLint, Prettier and Vitest config, `docker-compose.yml`, `.env.example`, the README, and `DECISIONS.md` (copied from §5 of the plan).
- **To check by hand:**
  - [ ] `npm install && npm test && npm run lint` pass on my machine
  - [ ] I can say what each script in `package.json` does
  - [ ] `.env.example` has no real values, and `.gitignore` covers `.env`
- **Trade-offs:**
  - One root `tsconfig.json` instead of one per workspace. Simpler to explain; `apps/web` gets its own in Phase 2 because it needs browser types.
  - `packages/shared` is imported as TypeScript source with no build step, so it can't go stale. Whatever runs the server must understand TypeScript.
  - `npm run lint` also runs the TypeScript compiler, because Vitest strips types without checking them.
  - There are no tests in this commit, so `npm test` uses `--passWithNoTests`. Task 0.2 removes that flag.
