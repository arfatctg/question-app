"use client";

import { useT } from "@/i18n/client";

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useT();
  return (
    <html lang="en">
      <body>
        <div
          style={{
            display: "flex",
            minHeight: "100vh",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: 16,
            fontFamily: "system-ui, sans-serif",
            padding: 24,
            textAlign: "center",
          }}
        >
          <h1 style={{ fontSize: 28, margin: 0 }}>
            {t("Something went wrong")}
          </h1>
          <p style={{ margin: 0, color: "#555" }}>
            {t("The application could not start. Please try again.")}
          </p>
          <button
            type="button"
            onClick={reset}
            style={{
              borderRadius: 9999,
              border: 0,
              background: "#000",
              color: "#fff",
              padding: "12px 24px",
              font: "inherit",
              cursor: "pointer",
            }}
          >
            {t("Try again")}
          </button>
        </div>
      </body>
    </html>
  );
}
