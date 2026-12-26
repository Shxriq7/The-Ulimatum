# THE ULTIMATUM

AI-assisted managed B2B lead generation: researched outreach, disciplined follow-up, and every reply triaged in minutes.

- **Architecture and where everything lives:** [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- **Account setup checklist:** [docs/SETUP.md](docs/SETUP.md)

## Stack

Next.js 16 (App Router, TS, Tailwind 4, shadcn/ui) · Supabase (Postgres, Auth, RLS) · Drizzle ORM · Inngest (jobs) · Gmail API (OAuth) · Claude API · Vercel

## Commands

| | |
|---|---|
| `pnpm dev` | App on http://localhost:3000 |
| `pnpm jobs:dev` | Inngest dev server on http://localhost:8288 (run alongside `pnpm dev`) |
| `pnpm db:generate` | Create a migration after editing `src/server/db/schema` |
| `pnpm db:migrate` | Apply migrations to `DIRECT_DATABASE_URL` / `DATABASE_URL` |
| `pnpm db:studio` | Browse the DB |
| `pnpm db:seed <email> "<client>"` | Bootstrap workspace + owner (+ first client) |
| `pnpm test` | Unit tests. Set `TEST_DATABASE_URL` to also run DB integration tests |
| `pnpm typecheck` · `pnpm lint` · `pnpm build` | What CI runs |

## Ground rules

1. Every tenant table has `workspace_id`. Every server query filters by it.
2. Schema changes go through `src/server/db/schema` → `pnpm db:generate` → commit the migration. CI fails on drift.
3. AI runs at prep time and its output is saved. Sending never calls AI.
4. No email leaves unless the campaign is approved, the draft is approved (by a person, or by the automatic checks on autopilot), the client isn't paused, the prospect isn't suppressed, and `SENDING_ENABLED=true`.
5. Secrets live in `.env.local` / Vercel env only. OAuth tokens are encrypted at rest.
