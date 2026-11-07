# Question App

Multi-tenant question-paper platform for Bangladeshi schools and coaching centres. Each institution
gets its own dashboard for building class → subject → lesson question banks and assembling exam papers;
a master dashboard manages institutions, subscriptions, taxonomy and the global question bank.

## Stack

- Next.js 15 (App Router) · React 19 · TypeScript
- Tailwind CSS v4 with CSS-variable theming
- PostgreSQL 17 + Prisma 6
- Radix UI primitives, React Hook Form, Zod, Sonner

## Local setup

1. Install dependencies:

   ```bash
   npm install
   ```

2. Start the database (host port 15432, to avoid Windows reserved ports):

   ```bash
   docker compose up -d
   ```

3. Create your env file from `.env.example`, then apply migrations and seed taxonomy:

   ```bash
   cp .env.example .env
   npx prisma migrate deploy
   npm run db:seed
   ```

4. Start the dev server:

   ```bash
   npm run dev
   ```

Open [http://localhost:3000](http://localhost:3000). `GET /api/health` reports database connectivity, uploads writability, and the age of the last subscription job.

## Scripts

| Script              | Purpose                            |
| ------------------- | ---------------------------------- |
| `npm run dev`       | Development server                 |
| `npm run build`     | Production build                   |
| `npm run lint`      | ESLint                             |
| `npm run typecheck` | TypeScript check                   |
| `npm run test`      | Unit and isolation tests (Vitest)  |
| `npm run e2e`       | End-to-end flows (Puppeteer)       |
| `npm run a11y`      | axe audit over institution + master routes |
| `npm run perf`      | Performance budget check (run against `npm run build && npm run start`) |
| `npm run health`    | Probe `/api/health`, non-zero on degradation |
| `npm run db:migrate`| Create and apply a dev migration   |
| `npm run db:seed`   | Seed taxonomy, roles and two demo institutions |
| `npm run db:studio` | Prisma Studio                      |
| `npm run cron:subscriptions` | Run the nightly subscription job by hand |
| `npm run backup`    | Backup database + uploads into `storage/backups/` |
| `npm run restore`   | Restore a backup directory (dry run without `--yes`) |
| `npm run drill:backup` | Restore into a scratch database and verify row counts |

Prisma settings and the seed command live in `prisma.config.ts`; the schema is `prisma/schema.prisma`. Operations — health alerts, backups, cron, deploy — are documented in [docs/operations.md](docs/operations.md). Deploying to Vercel, including the features that need a storage adapter first, is in [docs/deploy-vercel.md](docs/deploy-vercel.md).
