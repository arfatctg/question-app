# Deploying on Vercel

Vercel runs Next.js well, but its functions have a read-only filesystem, a 4.5 MB
request-body cap, no Chrome binary, and a fresh instance per request. This app was
built for a host with a disk, so some features need an adapter before they work
there. This page says exactly which, then walks the deploy.

## What works, and what does not

| Area | On Vercel | Why |
| --- | --- | --- |
| Sign-in, dashboard, users, roles | Works | — |
| Questions, papers, taxonomy, institutions, billing | Works | — |
| Reading published textbooks, search, reports | Works | The text lives in Postgres |
| Writing to `public/uploads` and `storage/` | **Fails** | The filesystem is read-only |
| Uploading question images, logos, imports | **Fails** | Same, plus the 4.5 MB cap |
| Uploading a textbook PDF (up to 120 MB) | **Fails** | 4.5 MB cap and the disk |
| Paper export to PDF | **Fails** | No Chrome or Edge on the platform |
| Nightly subscription job | Works | Vercel Cron calls `/api/cron/subscriptions` |

Everything in the last four rows keeps working if you deploy with the included
`Dockerfile` on a host with a volume instead (Render, Fly, a VPS). If you want
Vercel, read [Making uploads work](#making-uploads-work) and
[PDF export](#pdf-export) after the first deploy.

## 1. The repository

The project is pushed to `https://github.com/arfatctg/question-app` (private),
tracking `origin/master`. Vercel deploys from there; every push to `master`
triggers a build once the project is connected.

If you ever need to re-attach a clone:

```bash
git remote add origin https://github.com/arfatctg/question-app.git
git push -u origin master
```

## 2. Create a hosted PostgreSQL

Neon's free tier is enough to start; Supabase and Vercel Postgres work the same
way. You need two connection strings from the provider:

- **Pooled** — the host contains `-pooler`. This becomes `DATABASE_URL` on Vercel.
  Append `?sslmode=require&pgbouncer=true&connection_limit=1` if the provider does
  not add it.
- **Direct** — no `-pooler`. You use this once, from your machine, to run
  migrations and the seed. Serverless functions open many short-lived connections
  and a pooler is what keeps that from exhausting the database.

Keep both; you will need the direct one again for every future migration.

## 3. Migrate and seed the hosted database

Run this from your machine, with the **direct** URL, not the pooled one:

```bash
DATABASE_URL="postgresql://...DIRECT..." npx prisma migrate deploy
DATABASE_URL="postgresql://...DIRECT..." npm run db:seed
```

`prisma.config.ts` loads `.env` when the file exists, but variables already set in
the shell take precedence, so the inline value wins.

The seed creates the platform roles and the first super admin. Note the login it
prints — you sign in with it on the deployed site.

**If you are moving an existing database rather than starting fresh,** dump and
restore it, and copy `AUTH_SECRET` across unchanged. `AUTH_SECRET` derives the
AES key that encrypts stored AI provider keys with scrypt; a different secret
makes every saved key undecryptable. `/api/health` and the AI settings page will
both show the damage.

## 4. Import the project into Vercel

1. vercel.com → **Add New → Project** → import the GitHub repository.
2. Framework preset: **Next.js**. Leave the root directory and build command
   alone — `package.json` now runs `prisma generate` in `postinstall`, which is
   what produces the client during the build.
3. Add the environment variables below before the first deploy.

### Environment variables

| Variable | Value | Required |
| --- | --- | --- |
| `DATABASE_URL` | the **pooled** connection string | yes |
| `AUTH_SECRET` | same 32+ char secret as your other environments | yes |
| `AUTH_TRUST_HOST` | `true` | yes |
| `APP_URL` | `https://<your-project>.vercel.app` | yes |
| `MAIL_FROM` | `Question Paper <no-reply@yourdomain.com>` | yes |
| `CRON_SECRET` | 32+ random chars; Vercel sends it as the Bearer token | for cron |
| `SMTP_HOST` … `SMTP_PASS` | optional; without them mail is logged, not sent | no |
| `PIPRAPAY_*` | optional; online payment stays disabled until all are set | no |

Set them for **Production, Preview and Development** unless you have a separate
database per environment. `APP_URL` must be the real origin — invite and password
reset links are built from it.

Do not set `CHROME_PATH`; there is no browser to point it at.

## 5. Deploy

Vercel builds on push. The first build runs `npm install` → `prisma generate` →
`next build`.

`vercel.json` pins the functions to `sin1` (Singapore, the closest region to
Bangladesh) and registers the daily subscription cron at 02:00 UTC — 08:00 in
Dhaka.

**Cron on the Hobby plan runs at most once per day.** That is exactly what
`/api/cron/subscriptions` needs. `/api/cron/books`, which resumes a stalled
textbook extraction, would want every 10 minutes; Vercel will reject that
schedule on Hobby. Leave it out of `vercel.json` and either drive extraction from
the open browser page, as the UI already does, or move the project to Pro.

## 6. Check the deployment

```bash
curl -s https://<your-project>.vercel.app/api/health
```

The response should report `database: ok`. `storage` reports `degraded` — that is
expected on Vercel and is the signal that uploads are not wired up yet. Because
any degraded check returns HTTP 503, do not point an uptime monitor at the
default health endpoint until uploads are moved to blob storage.

Then open the site and sign in with the seeded super admin.

## Making uploads work

Moving uploads to Vercel Blob needs three things:

1. `@vercel/blob` and a `BLOB_READ_WRITE_TOKEN` in the project settings.
2. A storage adapter behind `src/lib/storage.ts` so `storeUpload`,
   `storeImportFile`, `storeBookSource`, `readBookSource` and `deleteBookSource`
   write to and read from the blob store instead of the disk. The function
   signatures and the `StoredFile` shape stay the same, so the callers do not
   change.
3. **Client-side uploads for anything over 4.5 MB.** A serverless function cannot
   receive a 120 MB PDF or a 15 MB page image, whatever the storage layer does.
   The upload controls have to post straight to Blob using a token route, then
   tell the server the resulting URL. Question images (10 MB) sit over the cap
   too, so this is not only a textbook problem.

Reading a textbook for extraction is the second half: `readBookSource` currently
returns a stream from disk and `pdf-lib` slices it page-range by page-range. From
Blob it becomes a `fetch` of the blob URL, and the 120 MB source has to fit in
function memory. A workable alternative is to slice the PDF in the browser before
upload and send only the eight-page chunk each extraction step needs.

## PDF export

`src/lib/pdf/render.ts` launches Chrome through `puppeteer-core`. Vercel has no
Chrome. Two options:

- **`@sparticuz/chromium`**, a build made for AWS Lambda, with
  `puppeteer-core` pointed at its `executablePath`. It works, at the cost of a
  large function bundle and cold starts measured in seconds.
- **Disable export on Vercel** and print from the browser instead. The print
  stylesheet already exists; `window.print()` from the paper preview produces the
  same A4 output.

The Docker image is the third option, and the only one that needs no code change.
