# 0001. Monorepo and toolchain

- Status: Accepted as the initial baseline
- Date: 2026-12-31

## Decision

- **pnpm workspaces**, without Turborepo or Nx. pnpm blocks undeclared dependencies, and two
  applications do not need a build orchestrator.
- **No `packages/*` yet.** Add a shared package when both applications need the same contract.
- **ES modules** in both applications.
- **Vitest** in both applications.
- **PostgreSQL 18** in Docker Compose, bound to loopback.
- **Exact versions** for dependencies; GitHub Actions pinned to commit hashes.

## Versions held back on purpose

| Package    | Pinned | Latest | Reason                                                             |
| ---------- | ------ | ------ | ------------------------------------------------------------------ |
| TypeScript | 6.0.3  | 7.1.2  | `typescript-eslint` 8.79 requires TypeScript below 6.1             |
| Prisma     | 7.10.1 | 8.0.2  | `@prisma/client` has no 8.x release; the CLI and client must match |

## Consequences

- Migrations are written by hand because Prisma cannot express roles, grants or Row-Level Security. See
  [ADR 0002](0002-row-level-security-and-database-roles.md).
