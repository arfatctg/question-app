import { headers } from "next/headers";
import { env } from "@/lib/env";

/**
 * Absolute origin of the current request. Behind the reverse proxy the Host
 * header is the public one, so this is what a user can actually paste around.
 */
export async function resolveBaseUrl() {
  const requestHeaders = await headers();
  const host =
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host");
  if (!host) return env().APP_URL.replace(/\/$/, "");
  const proto =
    requestHeaders.get("x-forwarded-proto") ??
    (host.startsWith("localhost") || host.startsWith("127.0.0.1")
      ? "http"
      : "https");
  return `${proto}://${host}`;
}
