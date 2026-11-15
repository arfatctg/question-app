export function contentDisposition(fileName: string) {
  const fallback =
    fileName
      .replace(/[^\x20-\x7e]+/g, "")
      .replace(/["\\]/g, "")
      .trim() || "question-paper.pdf";
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

export function safeFileName(title: string, version: number | null) {
  const slug = title
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  const suffix = version ? `-v${version}` : "";
  return `${slug || "question-paper"}${suffix}.pdf`;
}
