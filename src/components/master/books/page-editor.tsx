"use client";

import { RichTextEditor } from "@/components/questions/rich-text-editor";
import { sanitizeBookHtml } from "@/lib/books";

type Props = {
  chapterId: string;
  defaultValue?: string;
  placeholder?: string;
  minHeight?: number;
  voiceLanguage?: "BN" | "EN" | "MIXED";
};

export function PageEditor({
  chapterId,
  defaultValue = "",
  placeholder = "Copy the text of this page…",
  minHeight = 240,
  voiceLanguage,
}: Props) {
  async function upload(file: File) {
    const response = await fetch(`/api/master/books/chapters/${chapterId}/media`, {
      method: "POST",
      headers: { "Content-Type": file.type },
      body: file,
    });
    const data = (await response.json().catch(() => null)) as
      | { error?: string; url?: string }
      | null;
    if (!response.ok || !data?.url) {
      throw new Error(data?.error ?? "The image could not be uploaded.");
    }
    return data.url;
  }

  return (
    <RichTextEditor
      name="html"
      defaultValue={defaultValue}
      placeholder={placeholder}
      minHeight={minHeight}
      ariaLabel="Page content"
      voiceLanguage={voiceLanguage}
      sanitize={sanitizeBookHtml}
      imageUpload={upload}
    />
  );
}
