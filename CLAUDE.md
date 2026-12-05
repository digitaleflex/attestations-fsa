# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

FSA (Ferme Agropiscicole St André) attestation platform: issuing/verifying attestations, exams, internships, certifications. Next.js 16 App Router + TypeScript, Prisma + PostgreSQL 17, Better Auth (sessions + 2FA), Pusher, Resend, Upstash/ioredis rate limiting, S3/local storage. Docs, comments and UI strings are mostly in **French**. Package manager is **pnpm** (Node >= 24). Path alias `@/` maps to the repo root (there is no `src/`).

## Commands

```bash
pnpm dev                      # next dev
pnpm build                    # prisma generate && next build --webpack
pnpm lint                     # eslint .
npx tsc --noEmit              # typecheck (CI step)
pnpm test                     # vitest run (unit)
pnpm vitest run tests/proxy.test.ts            # single test file
pnpm vitest run -t "name pattern"              # single test by name
pnpm test:coverage            # CI enforces a coverage ratchet (72/68/77/73)
pnpm verify                   # tsc + eslint + vitest + destructive-migration check

pnpm db:migrate               # prisma migrate dev
pnpm db:deploy                # prisma migrate deploy
pnpm check:migrations         # rejects destructive migrations (also run in verify)
pnpm seed                     # seed via ts-node (tsconfig.seed.json)

pnpm e2e:setup                # start e2e Postgres (port 5434), migrate, seed
pnpm test:e2e                 # Playwright (e2e/, playwright.config.ts)
```

Local Postgres is expected on port **5433** (see `readme.md`) to avoid clashing with a native 5432. Copy `.env.example` to `.env`.

## Architecture

- **Routing** (`app/`): route groups `(public)` (verification, forms, formations, legal), `(user)` (candidate area), `admin/` (back-office with its own login/2FA), and `api/` (admin, attestations, auth, exams, internal, verifier, upload, pusher, health/ready…).
- **`proxy.ts`** (Next 16 replacement for middleware): optimistic pre-filter + request id + rate limiting of `/api/auth/*` (per-endpoint budgets, IP + hashed-session buckets). It must stay free of Prisma/Better Auth imports — `lib/rate-limit` is deliberately standalone so it is safe in the proxy bundle. Real session verification happens in route handlers and server layouts.
- **Auth in API routes**: use `requireAdmin` / user helpers from `lib/api-auth.ts` (backed by `lib/auth.ts`) in every sensitive route; return `{ response }` on failure. Permissions: `lib/permissions.ts`.
- **Attestations are legal/evidentiary documents** (`lib/attestations/`): issued attestations carry a code, PDF, hash and seal (`lib/crypto/seal.ts`). **Physical deletion is forbidden**; `lifecycle.ts` (pure, no DB) defines soft-delete (`deletedAt` + reason + author), public REVOKED status, and ARCHIVED session demotion, all requiring a reason (min length enforced). Don't bypass this with hard deletes.
- **Exams** (`lib/exams/`): status transitions, scoring, eligibility, enrollment; time-based opening/expiry done by cron endpoints under `app/api/internal/**` guarded by `Authorization: Bearer $CRON_SECRET` (idempotent, audited in `AuditLog`). `lib/jobs/` holds retention purge.
- **Storage** (`lib/storage/`): driver abstraction (local vs S3/R2 chosen from env, `S3_BUCKET`), object keys prefixed by usage (`cv/`, `stages/`, `attestations/`, `exports/`, `temporary/`), registry in `StoredObject` table.
- **Data**: `prisma/schema.prisma` (Account/Session/User from Better Auth; Attestation, Exam*, InternshipRequest, CorrectionRequest, AuditLog, Notification, Consent, StoredObject…). Tracking fields are added additively (TEXT, not enums) to avoid risky migrations; destructive migrations are blocked by `scripts/check-destructive-migrations.mjs`. `scripts/` also holds data-integrity, backup/restore-drill and R2 ops tooling.
- **Tests**: Vitest (`tests/` plus colocated `*.test.ts` in `lib/`), `tests/setup.ts` global setup, jsdom render tests for a11y; Playwright in `e2e/`. Vitest excludes `.worktrees/**` (stale copies of tests there previously caused false failures locally).
- **Deploy**: Docker (`Dockerfile`, `Dockerfile.migrator`, `compose.{local,prod}.yml`), GitHub Actions in `.github/workflows` (`test.yml` = tsc/eslint, unit+coverage, e2e; `deploy.yml` deploys straight to production (no staging) on a VPS behind Traefik: image build, pre-deploy backup, `migrate deploy`, health check, automatic rollback).

## Conventions

- Commit/PR style is conventional commits referencing issue numbers, e.g. `fix(deploy): … (#401)`.
- `.cursor/rules/codacy.mdc` asks to run Codacy CLI analysis after edits (provider `gh`, org `digitaleflex`, repo `attestations-fsa`) when the Codacy MCP tool is available.
- Planning/status docs live in `docs/`, `BACKLOG.md`, `PROGRESS.md`, `ISSUES.md`; `CONTRIBUTING.md` still says Next 15 (outdated).

## Candidate UX refactor

For work on `app/(user)/**` or the candidate-facing components, read `docs/design/candidate-mobile-first-ux.md` and the linked issue #485 before making changes. The brief is self-contained and intentionally replaces the need for screenshots. Preserve the existing `Design.md` tokens, `CandidateTabBar`, candidate APIs and exam focus mode; do not duplicate the mobile navigation or alter business rules for visual work.
