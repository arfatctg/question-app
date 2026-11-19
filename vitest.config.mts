import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // next-auth imports the extensionless "next/server" specifier, which
      // Vite cannot resolve outside the Next.js bundler.
      "next/server": fileURLToPath(
        new URL("./node_modules/next/server.js", import.meta.url),
      ),
    },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    setupFiles: ["./tests/setup.ts"],
    testTimeout: 20_000,
    hookTimeout: 20_000,
    server: {
      // Inline next-auth so the alias above resolves its imports; externalized
      // deps are loaded by Node, which cannot resolve "next/server".
      deps: { inline: ["next-auth"] },
    },
  },
});
