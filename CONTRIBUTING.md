# Contributing to RunwayPulse

Thanks for contributing! Please follow these lightweight conventions so the repository stays clean and maintainable.

## Local Workflow

1. Fork or branch from `main`: `git checkout -b feat/your-change`
2. Install dependencies: `npm install`
3. Make changes inside the appropriate module under `src/features/`, `src/components/`, `src/services/`, or `src/utils/`.
4. Add or update tests in `tests/`.
5. Verify before opening a PR:
   ```bash
   npm run typecheck
   npm test
   npm run build
   ```

## Conventions

- Keep UI components grouped by feature under `src/features/<feature>/`.
- Keep tests in `tests/*.test.ts` using `node:test` + `node:assert/strict`.
- Import static images via ES module imports (so Vite bundles and hashes them).
- Never commit `.env` files, API keys, or large unoptimized media captures.
- Clearly distinguish seeded demo data from live backend or browser-CV detections.
