// Triggers the nightly subscription job through the cron route so the same
// auth and code path is exercised locally and in production.
try {
  process.loadEnvFile(".env");
} catch {
  // Variables may already be exported by the caller.
}

const secret = process.env.CRON_SECRET;
if (!secret) {
  console.error("CRON_SECRET is not set, so the endpoint will refuse the request.");
  process.exit(1);
}

const base = process.env.APP_URL ?? "http://localhost:3000";
const response = await fetch(new URL("/api/cron/subscriptions", base), {
  headers: { authorization: `Bearer ${secret}` },
});

console.log(response.status, await response.text());
process.exitCode = response.ok ? 0 : 1;
