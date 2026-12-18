"use client";

import * as React from "react";
import { useParams, useSearchParams } from "next/navigation";
import { Camera, CheckCircle2, Loader2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export default function PhoneCapturePage() {
  const params = useParams<{ sessionId: string }>();
  const searchParams = useSearchParams();
  const sessionId = params.sessionId;
  const token = searchParams.get("token") ?? "";

  const [uploading, setUploading] = React.useState(false);
  const [uploadedCount, setUploadedCount] = React.useState(0);
  const [error, setError] = React.useState<string | null>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);

  async function handleFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    setError(null);
    setUploading(true);
    try {
      const formData = new FormData();
      for (const file of Array.from(files)) {
        formData.append("files", file);
      }
      const res = await fetch(
        `/api/students/scan-session/${encodeURIComponent(sessionId)}?token=${encodeURIComponent(token)}`,
        { method: "POST", body: formData },
      );
      const data = (await res.json()) as {
        ok?: boolean;
        saved?: string[];
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setError(data.error ?? "Upload failed. Please scan the QR code again.");
        return;
      }
      setUploadedCount((c) => c + (data.saved?.length ?? files.length));
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <div className="flex min-h-dvh items-center justify-center bg-surface p-4">
      <Card className="flex w-full max-w-md flex-col items-center gap-4 p-6 text-center">
        <div className="grid size-14 place-items-center rounded-full bg-brand/10 text-brand">
          <Camera className="size-7" />
        </div>
        <div>
          <h1 className="text-lg font-bold">Student List Camera</h1>
          <p className="mt-1 text-xs text-muted-foreground">
            Take photos of your student list pages. They will appear
            automatically on your computer.
          </p>
        </div>

        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          capture="environment"
          multiple
          className="hidden"
          onChange={(e) => void handleFiles(e.target.files)}
        />

        <Button
          type="button"
          variant="brand"
          size="lg"
          disabled={uploading || !token}
          onClick={() => inputRef.current?.click()}
          className="w-full gap-2"
        >
          {uploading ? (
            <Loader2 className="size-5 animate-spin" />
          ) : (
            <Upload className="size-5" />
          )}
          {uploading ? "Uploading…" : "Take or Choose Photos"}
        </Button>

        {uploadedCount > 0 ? (
          <div className="flex items-center gap-2 rounded-xl bg-emerald-50 px-4 py-2.5 text-sm font-medium text-emerald-800">
            <CheckCircle2 className="size-4 shrink-0" />
            <span>
              {uploadedCount} photo{uploadedCount === 1 ? "" : "s"} sent to your
              browser!
            </span>
          </div>
        ) : null}

        {error ? (
          <p className="rounded-xl bg-destructive/10 px-4 py-2 text-xs text-destructive">
            {error}
          </p>
        ) : null}
      </Card>
    </div>
  );
}
