# Deploying on Hostinger shared hosting

Hostinger's Business and Cloud plans run managed Node.js applications. The
Single and Premium plans do not — open hPanel and look for a **Node.js** entry
under the website before going any further. If it is missing, this page does not
apply and you need a VPS or another host.

## Three ways to host this app

| | Vercel | Hostinger shared | Hostinger VPS |
| --- | --- | --- | --- |
| Uploads (images, imports, textbook PDFs) | needs a Blob adapter first | **works as-is** | works as-is |
| Request body size | 4.5 MB cap | no practical cap | no cap |
| PDF export | no Chrome | no Chrome | works (`Dockerfile` installs Chromium) |
| Database | external Postgres | external Postgres | own Postgres in Docker |
| Persistent disk | none | yes | yes |
| Setup effort | medium | low | medium |

Shared hosting is the closest fit of the two managed options because this app was
written for a disk. Its one real gap is PDF export.

## What still does not work

- **Paper export to PDF.** `src/lib/pdf/render.ts` launches Chrome through
  `puppeteer-core`; shared hosting cannot install a browser. Use the print
  stylesheet and the browser's own print dialog, or move to a VPS.
- **Long extraction requests.** Each textbook-extraction step is one AI call
  allowed up to 120 seconds in code. Shared hosting front-ends often cut a
  request earlier. Runs may stop partway through a chapter; the retry and resume
  controls on the extraction page cover it, but test one real chapter before
  relying on it.
- **Background workers.** There are none. Everything is request-driven, which
  matches how the app is built, and the nightly job is triggered by cron instead.

## Before you start

1. **Node 22.** Hostinger sometimes defaults new apps to Node 18, which reached
   end of life in April 2025 and is too old for Next.js 15. Set 22 explicitly in
   the Node.js panel.
2. **A hosted PostgreSQL.** Hostinger shared plans offer MySQL only — Postgres is
   VPS-only. Use Neon (free tier is enough) or Supabase. You need two connection
   strings: the **pooled** one (its host contains `-pooler`) for the app, and the
   **direct** one for migrations, which you run from your machine once.
3. **Enough memory to build.** `next build` needs roughly 1–2 GB. Cloud Startup
   (3 GB) is comfortable; Business is tighter, so watch the first build's logs.

## 1. Prepare the database

From your machine, in the project directory, against the **direct** URL:

```bash
DATABASE_URL="postgresql://...DIRECT..." npx prisma migrate deploy
DATABASE_URL="postgresql://...DIRECT..." npm run db:seed
```

`prisma.config.ts` loads `.env` when the file exists, but a variable already set
in the shell wins, so the inline value is what gets used.

The seed creates the platform roles and the first super admin and prints its
login. If you are moving an existing database rather than starting fresh, copy
`AUTH_SECRET` across unchanged — it derives the AES key that encrypts stored AI
provider keys, and a different secret makes every saved key undecryptable.

## 2. Create the application in hPanel

In the site's **Node.js** section:

| Field | Value |
| --- | --- |
| Node version | 22 |
| Repository | `https://github.com/arfatctg/question-app`, branch `master` |
| Install command | `npm ci` |
| Build command | `npm run build` |
| Start command | `npm start` |

`package.json` runs `prisma generate` on install, which produces the client for
Linux. Do not commit a client built on Windows and upload it — the native engine
is platform-specific.

Add the environment variables **before the first build**, either in the panel's
environment section or, if the panel has none, as a `.env` file in the
application directory (both Next.js and `prisma.config.ts` read it):

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | the **pooled** connection string |
| `AUTH_SECRET` | 32+ chars, same value as every other environment |
| `AUTH_TRUST_HOST` | `true` |
| `APP_URL` | `https://yourdomain.com` |
| `MAIL_FROM` | `Question Paper <no-reply@yourdomain.com>` |
| `CRON_SECRET` | 32+ random chars |

Optional: `SMTP_HOST` / `SMTP_PORT` / `SMTP_SECURE` / `SMTP_USER` / `SMTP_PASS`
for real mail delivery, `PIPRAPAY_*` for online payment. Without SMTP the app
logs mail instead of sending it, so invitation and reset links stay readable in
`message_logs`.

`.env` is gitignored, so it never arrives with the repository — create it on the
server.

## 3. Deploy

Trigger the first build from the panel, or push to `master` if automatic
deployment is enabled. When it finishes, open the domain and sign in with the
seeded super admin.

**Uploading an archive instead of connecting the repository.** Some setups only
offer "Upload your app files" (`.zip`, `.tar.gz`, `.tgz`). Build one from tracked
files so `.env`, `node_modules`, `.next`, `storage/` and `public/uploads` never
leave your machine:

```bash
git ls-files -z --cached --others --exclude-standard \
  -- ':(exclude)question-app.tar.gz' | tar --null -T - -czf question-app.tar.gz
```

`git ls-files` (not `git archive HEAD`) so uncommitted fixes such as
`next.config.ts` are included, and `--others` so untracked-but-needed files such
as `src/app/fonts/*.woff2` are not silently left out. The exclude keeps the
archive from adding itself. Re-upload and rebuild after every change.

```bash
curl -s https://yourdomain.com/api/health
```

All three checks should report `ok` — unlike Vercel, the storage check passes
here because `public/uploads` really is writable.

## 4. Schedule the nightly job

hPanel → **Advanced → Cron Jobs**, once a day:

```bash
curl -s -H "Authorization: Bearer $CRON_SECRET" https://yourdomain.com/api/cron/subscriptions
```

Keep the secret in the cron line itself (`-H "Authorization: Bearer <actual-secret>"`),
since the shell the cron runs in does not inherit the app's environment. Each run
writes a `job_runs` row, which `/api/health` reads — a stale or failed row
degrades the health check.

## Watch out for

- **Redeploys and uploads.** `public/uploads/` and `storage/` are not in git. If
  the panel's deploy step replaces the application directory instead of updating
  it, a redeploy will delete every uploaded file and every textbook PDF. Confirm
  this on your first redeploy with a test upload before you have real data, and
  keep `npm run backup` copying `public/uploads` and `storage/` off the host
  either way.
- **Memory during extraction.** Parsing and slicing a large textbook PDF happens
  in memory. A 120 MB source plus one eight-page slice is fine on 3 GB; on a
  smaller plan, expect the request to be killed rather than an error to be
  shown.
- **HTTPS on temporary domains.** Hostinger does issue certificates for the
  temporary preview hostname (`https://<name>.hostingersite.com`), so use that
  `https://` URL for `APP_URL` while you are still on the temporary domain —
  auth cookies are `Secure` in production and will not work over `http://`.
- **`next/font` errors: `Cannot read properties of null (reading '1')`.** The
  build host has no outbound network, so `next/font/google` cannot fetch a font
  and the build dies. Both families are vendored in `src/app/fonts/` and loaded
  with `next/font/local`. Adding a new Google font to a screen will break the
  build again — vendor the `.woff2` into the repo instead.
- **Prerender errors during the build** — e.g.
  `Error occurred prerendering page "/master/plans"` with
  `Authentication failed against database server ... credentials for '(not available)'`.
  The build host does not have the runtime environment, so any page that queries
  Postgres must not be prerendered. `src/app/layout.tsx` sets
  `export const dynamic = "force-dynamic"`, which applies to every screen below
  it, so `next build` never opens a database connection. Do not remove it, and do
  not add `generateStaticParams` to a database-backed route.
- **Database auth failures at runtime** (health check returns 503). Re-paste
  `DATABASE_URL` in hPanel: no surrounding quotes, the full
  `postgresql://user:password@host/db?sslmode=require` on one line. If it still
  fails, drop `&channel_binding=require` from the end — Prisma does not need it
  and some driver versions reject it.
- **`EAGAIN` / "can't spawn worker thread" during the build.** The build reaches
  "Collecting page data" and dies with
  `OS can't spawn worker thread: Resource temporarily unavailable (os error 11)`
  or `spawn ... node EAGAIN`, sometimes followed by `kill EPERM`. This is the
  shared plan's per-account process/thread cap, not memory: Next.js starts one
  worker per CPU to generate pages. `next.config.ts` sets
  `experimental.cpus: 1` to keep that to a single worker. If a build still hits
  it, add `experimental.workerThreads: true` beside it so workers become threads
  in one process instead of separate processes.
