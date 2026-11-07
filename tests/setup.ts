import { existsSync } from "node:fs";

// Next.js loads .env automatically; Vitest does not.
if (existsSync(".env")) process.loadEnvFile(".env");
