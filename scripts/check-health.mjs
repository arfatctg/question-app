// Probes /api/health and exits non-zero when the app reports degradation.
// Suitable for an uptime monitor, a cron entry, or a deploy smoke test.
//
// Usage:
//   npm run health
//   npm run health -- --url=https://app.example.com --timeout=15000
//
// Env: HEALTH_URL (default http://localhost:3000/api/health), HEALTH_TIMEOUT (ms)

function parseArgs(argv) {
  const args = { url: process.env.HEALTH_URL ?? "http://localhost:3000/api/health" };
  for (const arg of argv) {
    if (arg.startsWith("--url=")) args.url = arg.slice("--url=".length);
    else if (arg.startsWith("--timeout=")) args.timeout = Number(arg.slice("--timeout=".length));
  }
  args.timeout ??= Number(process.env.HEALTH_TIMEOUT ?? 10000);
  return args;
}

function formatCheck(name, value) {
  if (!value) return `  ${name.padEnd(9)} missing`;
  const detail = Object.entries(value)
    .filter(([key]) => key !== "status")
    .map(([key, item]) => `${key}=${item}`)
    .join(" ");
  return `  ${name.padEnd(9)} ${String(value.status).toUpperCase().padEnd(9)} ${detail}`;
}

async function main() {
  const { url, timeout } = parseArgs(process.argv.slice(2));
  const startedAt = Date.now();

  let response;
  try {
    response = await fetch(url, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(timeout),
    });
  } catch (error) {
    console.error(`UNREACHABLE ${url} — ${error.message}`);
    process.exit(1);
  }

  const elapsed = Date.now() - startedAt;
  const body = await response.text();

  let payload = null;
  try {
    payload = JSON.parse(body);
  } catch {
    // Non-JSON body (proxy error page, HTML 502) is itself a failure.
  }

  console.log(`${url} → HTTP ${response.status} in ${elapsed}ms`);

  if (!payload) {
    console.error("Response was not JSON:");
    console.error(body.slice(0, 500));
    process.exit(1);
  }

  console.log(`status: ${payload.status}  checkedAt: ${payload.checkedAt}`);
  for (const [name, value] of Object.entries(payload.checks ?? {})) {
    console.log(formatCheck(name, value));
  }

  if (payload.status !== "ok" || !response.ok) {
    process.exit(1);
  }
}

await main();
