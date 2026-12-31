# DigiPrescriber

Bangladesh-first digital prescription and doctor practice management SaaS.
[DigiPrescriber_Product_Architecture_and_Roadmap.md](docs/architecture/DigiPrescriber_Product_Architecture_and_Roadmap.md)
is the product and architecture baseline. Decisions are recorded in [docs/decisions](docs/decisions).

**Status:** early development. People can register, sign in, reset a password, create a workspace, keep a patient list and write prescription drafts that save themselves, with a search for registered medicines. Prescriptions cannot be finalized or printed yet. Do not enter real patient data.

## Layout

| Path                      | Contents                                          |
| ------------------------- | ------------------------------------------------- |
| `apps/api`                | NestJS REST API, Prisma schema                    |
| `apps/web`                | React + Vite web application                      |
| `infrastructure/docker`   | Docker Compose and images for running locally     |
| `infrastructure/database` | Database roles and privileges                     |
| `docs/architecture`       | Architecture baseline, security and schema design |
| `docs/decisions`          | Architecture Decision Records                     |

## Run locally

Requires Node.js 24, pnpm 10 (`npm install --global pnpm@10.34.11`) and Docker with Compose v2.

### Everything in Docker

```sh
pnpm env:init          # first time only: creates .env and .env.database with random local passwords
pnpm app:up            # builds and starts PostgreSQL, migrations, test inbox, API and web
pnpm app:logs          # follows the logs
pnpm app:down          # stops everything and keeps the database
```

This runs production builds. Run `pnpm app:up` again after changing code.

### Development with live reload

Stop the Docker API and web first (`pnpm app:down`): both ways use the same ports.

```sh
pnpm install
pnpm env:init          # first time only
pnpm db:generate       # generates the Prisma client
pnpm db:up             # starts PostgreSQL and the test inbox
pnpm db:setup          # creates the database roles; safe to repeat
pnpm db:migrate        # applies migrations
pnpm dev               # API and web together
```

| Service    | Address                            |
| ---------- | ---------------------------------- |
| Web        | http://127.0.0.1:5173              |
| API live   | http://127.0.0.1:4000/health/live  |
| API ready  | http://127.0.0.1:4000/health/ready |
| Test inbox | http://127.0.0.1:8025              |
| PostgreSQL | 127.0.0.1:5442                     |

Open the web app at exactly the `WEB_ORIGIN` address in `.env`. The API refuses changes sent from any other
address, including `localhost` in place of `127.0.0.1`. Use Chrome or Firefox: Safari refuses the session cookie
without HTTPS.

Emails are not delivered. The test inbox catches them all; open it to find the registration link.

Everything listens on loopback only. `/health/live` means the process is up; `/health/ready`
returns 503 when the database does not answer.

### Database access

| File            | Used by                          | Contains                                                   |
| --------------- | -------------------------------- | ---------------------------------------------------------- |
| `.env`          | The API                          | Restricted logins, web origin and identifier hash key      |
| `.env.database` | Docker, setup, migrations, tests | Administrator and migration logins; never given to the API |

`pnpm db:setup` applies changed role passwords. The administrator password is fixed when the volume is
first created. `pnpm db:down` stops PostgreSQL and the test inbox and keeps its data.

### Medicine list

The list is not in this repository, because permission to redistribute it has not been confirmed. Search finds
nothing until it is imported.

```sh
pnpm medicines:fetch             # about 12 minutes; saves to the ignored data folder
pnpm medicines:import            # checks and counts only
pnpm medicines:import --apply
pnpm medicines:review --hide <code> --reviewed-by "Name, qualification"   # after a qualified review
```

Migrations are written by hand, together with `schema.prisma`; follow the rules in the
[schema design](docs/architecture/schema-v1/README.md#migration-strategy). Never use `prisma db push`,
`migrate dev` or `migrate reset`.

On a slow connection, if `pnpm install` times out, use
`pnpm install --network-concurrency=6 --fetch-timeout=300000`.

## Checks

CI runs the same commands, except the browser tests.

```sh
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test                # no database needed
pnpm test:integration    # needs `pnpm db:up`; rebuilds the digiprescriber_test database
pnpm build
pnpm test:e2e            # needs `pnpm app:up` and Chrome; first run `playwright install firefox` in apps/web
```

## Rules

- Never commit `.env`, `.env.database` or any secret. Add new API variables to `.env.example` and `apps/api/src/config/env.ts`.
- Reach tenant data only through `TenantDatabase.run`, and record an audit event with identifiers and field
  names only, never patient details.
- Every route declares `@Public()` or `@SignedIn()`; otherwise it is refused.
- Raw database clients stay inside `apps/api/src/database`. Lint blocks importing them elsewhere.
- A migration that changes policies or grants must also update the approved list in
  `apps/api/test/catalogue.integration.test.ts`.
- Use synthetic data only. Real patient data must not enter development or tests.
- Pin exact dependency versions.
