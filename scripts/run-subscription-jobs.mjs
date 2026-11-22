// Triggers the nightly jobs through the cron routes so the same auth and code
// path is exercised locally and in production.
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
const endpoints = ["/api/cron/subscriptions", "/api/cron/cleanup"];

let failed = false;
for (const path of endpoints) {
  try {
    const response = await fetch(new URL(path, base), {
      headers: { authorization: `Bearer ${secret}` },
    });
    console.log(path, response.status, await response.text());
    if (!response.ok) failed = true;
  } catch (error) {
    console.log(path, "request failed", error.message);
    failed = true;
  }
}

process.exitCode = failed ? 1 : 0;
