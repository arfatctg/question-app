import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: [
    "puppeteer-core",
    "pdfjs-dist",
    "@napi-rs/canvas",
  ],
  experimental: {
    serverActions: {
      bodySizeLimit: "12mb",
    },
    // Hostinger's shared plan caps processes per account; the default
    // one-worker-per-CPU build spawns enough to fail with EAGAIN.
    cpus: 1,
  },
};

export default nextConfig;
