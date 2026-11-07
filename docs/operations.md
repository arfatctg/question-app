# Operations runbook

Day-two operations for the question-paper platform: health, backups, the nightly
subscription job, and deployment. Nothing here prints secrets — all credentials
come from the environment.

## Health

`GET /api/health` is public, uncached (`Cache-Control: no-store`), and returns
200 when every check passes or 503 when any check is degraded.

```json
{
  "status": "ok",
  "checks": {
    "database": { "status": "ok", "latencyMs": 5 },
    "storage": { "status": "ok" },
    "jobs": {
      "status": "ok",
      "job": "subscriptions",
      "lastStatus": "ok",
      "lastRunAt": "2026-11-02T16:32:24.553Z",
      "ageHours": 0,
      "maxAgeHours": 36
    }
  },
  "checkedAt": "2026-11-02T16:32:28.949Z"
}
```

| Check | Degrades when | First thing to look at |
| --- | --- | --- |
| `database` | `SELECT 1` fails or times out | Postgres container/service, connection pool, disk space |
| `storage` | `public/uploads` is missing or not writable | Volume mount, ownership, disk space |
| `jobs` | last `subscriptions` run failed, or is older than 36h | `job_runs` table, cron scheduler, `/api/cron/subscriptions` logs |

`jobs` reports `unknown` (not degraded) before the first run — a fresh install is
not an incident.

Probe it from a terminal or a scheduled job:

```bash
npm run health -- --url=https://app.example.com
```

Exit code 0 means healthy; 1 means unreachable or degraded. Point an uptime
monitor (BetterStack, UptimeRobot, a cloud health check) at `/api/health` and
alert on two consecutive non-200 responses, so a single blip does not page.

### Alerts to configure

1. **Health endpoint non-200 for 2 consecutive checks.** Highest signal — covers
   the database, disk, and a stalled cron in one page.
2. **Error log rate.** `logger.error` emits one JSON line per failure; alert when
   the rate exceeds ~5/min for 5 minutes.
3. **Backup age.** Alert if `storage/backups/` has no directory newer than 48h.
4. **Disk usage on the app host** above 85% — uploads and exports grow silently.

## Nightly subscription job

`/api/cron/subscriptions` lapses subscriptions past their grace period and sends
renewal reminders at 30, 7 and 1 days. It requires `Authorization: Bearer $CRON_SECRET`.

Every pass writes a row to `job_runs` (`status` = `running` → `ok` | `failed`,
with the run summary in `detail`). `/api/health` reads the newest row.

Schedule it once a day. Example crontab (06:00 local, app on the same host):

```bash
0 6 * * * cd /srv/question-app && CRON_SECRET=... APP_URL=https://app.example.com npm run cron:subscriptions >> storage/logs/cron.log 2>&1
```

On a platform with scheduled jobs (Vercel Cron, Render Cron, GitHub Actions),
call the URL with the bearer token instead of running the script.

The job is idempotent: reminders are keyed per subscription, threshold and period
end in `message_logs.template`, so a duplicate trigger sends nothing.

### If the job stops running

1. `SELECT job, status, started_at, detail FROM job_runs ORDER BY started_at DESC LIMIT 10;`
   — no recent rows means the scheduler is not calling the endpoint.
2. Confirm `CRON_SECRET` matches between the app environment and the scheduler.
3. Hit the endpoint manually with the token; a 401 means the secret is wrong, a
   500 means the pass itself threw.
4. Missed days self-heal: expiry has no lower bound, so the next successful run
   lapses everything already past its grace window.

## Backups

`npm run backup` writes `storage/backups/<timestamp>/`:

| Artifact | Contents |
| --- | --- |
| `database.dump` | `pg_dump -Fc` of the whole database |
| `uploads.tar.gz` | `public/uploads` (question images, extraction uploads) |
| `files.tar.gz` | `storage/imports`, `storage/exports` |
| `manifest.json` | bytes + sha256 per artifact, row counts for key tables |

Backups older than `BACKUP_KEEP` days (default 14) are pruned automatically.

Run it nightly, then copy the directory off the host — a backup on the same disk
as the database is not a backup. Example: `aws s3 sync storage/backups s3://bucket/qp-backups/`.

```bash
0 3 * * * cd /srv/question-app && npm run backup >> storage/logs/backup.log 2>&1
```

### Restore

```bash
# Inspect first (no --yes = dry run)
node scripts/restore.mjs storage/backups/2026-11-02T03-00-00-000Z

# Restore database + files into the live database
node scripts/restore.mjs storage/backups/2026-11-02T03-00-00-000Z --yes

# Database only, into a scratch database
node scripts/restore.mjs storage/backups/2026-11-02T03-00-00-000Z --yes --db=question_app_scratch --no-files
```

The script verifies every checksum and size in `manifest.json` before touching
anything, creates the target database if it does not exist, terminates open
connections, and runs `pg_restore --clean --if-exists`. **A restore replaces the
target database** — take a backup immediately before restoring over production.

After restoring, run `npx prisma migrate deploy` to apply any migrations newer
than the dump, then `npm run health`.

### Monthly drill

```bash
npm run drill:backup
```

Takes a fresh backup, restores it into a throwaway `question_app_drill_*`
database, compares row counts for the eight most important tables, prints a
pass/fail table, and always drops the scratch database. A drill that fails means
the last backup would not have saved you — investigate before the next release.

## Deploy

Prerequisites: Node 20+, PostgreSQL 16+, a writable volume for `public/uploads`
and `storage/`, and the environment below.

### Required environment

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Postgres connection string |
| `AUTH_SECRET` | Auth.js JWT signing key (`openssl rand -base64 32`). Also the input for AI-provider key encryption, which derives its AES key with scrypt — rotating it makes previously stored AI keys unreadable. |
| `APP_URL` | Public origin, e.g. `https://app.example.com` — used in invite and reset links |
| `MAIL_FROM` | From address on outgoing mail |
| `CRON_SECRET` | Bearer token for `/api/cron/subscriptions` (the endpoint is disabled when unset) |

Optional: `SMTP_HOST` / `SMTP_PORT` / `SMTP_SECURE` / `SMTP_USER` / `SMTP_PASS`
for mail delivery, `BACKUP_KEEP` for backup retention, `NODE_ENV`.

Without `SMTP_HOST`, mail is logged to the server console and recorded in
`message_logs` with status `QUEUED`, so invitation and reset links stay
retrievable during setup. With it set, `mailer.ts` sends over SMTP and records
`SENT` with the provider message id, or `FAILED` with the error. There is no SMS
gateway; `sendSms` only records `message_logs` rows.

Never commit `.env`; set variables in the platform's secret store.

### Release steps

```bash
npm ci
npx prisma migrate deploy
npm run build
npm run start
```

`migrate deploy` must run before `start`, and only with the previous instance
stopped or migrated first — `npm run start` does not migrate on boot.

### Docker

`Dockerfile` builds a Node 22 image with Chromium (PDF export) and the Noto /
Bengali fonts installed. The container entrypoint applies migrations, then
starts Next:

```bash
docker build -t question-app .
docker run -d --name question-app \
  --env-file .env \
  -p 3000:3000 \
  -v question-app-uploads:/app/public/uploads \
  -v question-app-storage:/app/storage \
  question-app
```

`GET /api/health` is the container healthcheck. When the database also runs in
Docker, point `DATABASE_URL` at the database service name, not `localhost`, and
run backups from the host (`docker exec question-app npm run backup` writes into
the container's volume) or from a sidecar that mounts the same volume —
whichever you choose, keep copying `storage/backups/` off the host as below.

Smoke test after every deploy:

```bash
npm run health -- --url=https://app.example.com
curl -s -o /dev/null -w "%{http_code}\n" https://app.example.com/login   # expect 200
npm run e2e -- --base=https://app.example.com                            # optional, needs test accounts
```

### Domain, TLS, email

- Terminate TLS at the load balancer or reverse proxy (Caddy or nginx with
  certbot). Redirect HTTP → HTTPS and keep HSTS on. `APP_URL` must be the HTTPS
  origin or invite, reset and payment links point at the wrong host; set
  `AUTH_TRUST_HOST=true` behind a proxy.
- `public/uploads` is served by Next from the app host; if a CDN or reverse
  proxy sits in front, make sure `/uploads/*` is proxied and cached.
- Email: set `SMTP_HOST` (plus port/credentials), verify the sending domain
  (SPF, DKIM, DMARC), then request a password reset on a real account and confirm
  the `message_logs` row is `SENT` before inviting institutions.

### Rollback

The build is immutable, so rollback is: redeploy the previous release, then run
`npx prisma migrate resolve --rolled-back <migration>` only if the migration must
be undone. Restore from backup only when data is corrupted, not to undo a deploy.

## Local checks

```bash
npm run typecheck && npm run lint && npm test
npm run a11y     # axe over institution + master routes
npm run perf     # performance budgets from e2e/perf-budgets.json
```

Run `npm run perf` against a production server: `npm run build && npm run start`,
then `npm run perf`. Dev-mode numbers are dominated by Turbopack's unminified,
uncompressed bundles and will report transfer/decoded budgets as overrun even
when production is well inside them.

Stop `npm run dev` before `npm run build` or `npx prisma generate` — a running
Turbopack server holds locks on `.next` and the generated client.
