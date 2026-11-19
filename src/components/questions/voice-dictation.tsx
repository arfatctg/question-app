"use client";

import * as React from "react";
import { Loader2, Mic, Square } from "lucide-react";
import { useT } from "@/i18n/client";
import type { Translate } from "@/i18n/translate";
import { cn } from "@/lib/utils";
import { transcribeVoice } from "@/lib/tenant-question-actions";

type VoiceLanguage = "BN" | "EN" | "MIXED";

type RecognitionLanguage = "bn-BD" | "en-US";

type SpeechRecognitionResultLike = {
  readonly isFinal: boolean;
  readonly length: number;
  readonly [index: number]: { transcript: string };
};

type SpeechRecognitionResultListLike = {
  readonly length: number;
  readonly [index: number]: SpeechRecognitionResultLike;
};

type SpeechRecognitionEventLike = {
  resultIndex: number;
  results: SpeechRecognitionResultListLike;
};

type SpeechRecognitionErrorEventLike = { error: string };

type SpeechRecognitionLike = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start(): void;
  stop(): void;
  abort(): void;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
};

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

const MAX_RECORDING_SECONDS = 120;

const RECOGNITION_LANGUAGES: { value: RecognitionLanguage; label: string }[] = [
  { value: "bn-BD", label: "বাংলা" },
  { value: "en-US", label: "English" },
];

function recognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const scope = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null;
}

export function defaultRecognitionLanguage(
  language?: VoiceLanguage,
): RecognitionLanguage {
  return language === "EN" ? "en-US" : "bn-BD";
}

function describeError(t: Translate, code: string) {
  switch (code) {
    case "not-allowed":
    case "service-not-allowed":
      return t(
        "Microphone access is blocked. Allow the microphone for this site in your browser settings.",
      );
    case "audio-capture":
      return t("No microphone was found. Check that one is connected and selected.");
    case "network":
      return t(
        "Speech recognition needs an internet connection. Check your connection and try again.",
      );
    case "language-not-supported":
      return t(
        "This browser cannot recognise Bangla. Switch the voice language to English, or use Chrome.",
      );
    case "no-speech":
      return t("We didn't hear anything. Tap Voice and try again.");
    default:
      return t("Voice typing stopped unexpectedly. Try again.");
  }
}

function charBefore(editor: HTMLElement, range: Range) {
  const probe = range.cloneRange();
  probe.selectNodeContents(editor);
  probe.setEnd(range.startContainer, range.startOffset);
  return probe.toString().slice(-1);
}

export function VoiceButton({
  editorRef,
  onInsert,
  language,
  fallbackEnabled = false,
}: {
  editorRef: React.RefObject<HTMLDivElement | null>;
  onInsert: () => void;
  language?: VoiceLanguage;
  /** Tenant pages may fall back to the server recorder when Web Speech is unavailable. */
  fallbackEnabled?: boolean;
}) {
  const [speechSupported, setSpeechSupported] = React.useState<boolean | null>(
    null,
  );

  React.useEffect(() => {
    setSpeechSupported(recognitionCtor() !== null);
  }, []);

  if (speechSupported === null) return null;
  if (speechSupported) {
    return (
      <SpeechButton
        editorRef={editorRef}
        onInsert={onInsert}
        language={language}
      />
    );
  }
  if (!fallbackEnabled) return null;
  return (
    <RecorderButton
      editorRef={editorRef}
      onInsert={onInsert}
      language={language ?? "BN"}
    />
  );
}

function SpeechButton({
  editorRef,
  onInsert,
  language,
}: {
  editorRef: React.RefObject<HTMLDivElement | null>;
  onInsert: () => void;
  language?: VoiceLanguage;
}) {
  const t = useT();
  const [listening, setListening] = React.useState(false);
  const [interim, setInterim] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [speechLanguage, setSpeechLanguage] =
    React.useState<RecognitionLanguage>(() =>
      defaultRecognitionLanguage(language),
    );

  const recognitionRef = React.useRef<SpeechRecognitionLike | null>(null);
  const activeRef = React.useRef(false);
  const caretRef = React.useRef<Range | null>(null);
  const chosenRef = React.useRef(false);

  React.useEffect(() => {
    if (chosenRef.current || listening) return;
    setSpeechLanguage(defaultRecognitionLanguage(language));
  }, [language, listening]);

  React.useEffect(() => {
    return () => {
      activeRef.current = false;
      recognitionRef.current?.abort();
    };
  }, []);

  function rememberCaret() {
    const editor = editorRef.current;
    const selection = window.getSelection();
    if (!editor || !selection || selection.rangeCount === 0) {
      caretRef.current = null;
      return;
    }
    const range = selection.getRangeAt(0);
    caretRef.current = editor.contains(range.startContainer)
      ? range.cloneRange()
      : null;
  }

  /** Inserts plain text at the live caret, or at the caret captured on start. */
  function insertText(text: string) {
    const editor = editorRef.current;
    if (!editor) return;

    const selection = window.getSelection();
    const live =
      selection && selection.rangeCount > 0
        ? selection.getRangeAt(0)
        : null;

    const range = document.createRange();
    if (live && editor.contains(live.startContainer)) {
      range.setStart(live.startContainer, live.startOffset);
      range.setEnd(live.endContainer, live.endOffset);
    } else if (
      caretRef.current &&
      editor.contains(caretRef.current.startContainer)
    ) {
      range.setStart(
        caretRef.current.startContainer,
        caretRef.current.startOffset,
      );
      range.setEnd(caretRef.current.endContainer, caretRef.current.endOffset);
    } else {
      range.selectNodeContents(editor);
      range.collapse(false);
    }
    range.collapse(true);

    // Dictation resumes in a fresh session each time, so the separator has to
    // come from what is already in the editor at this caret, not from state.
    const previous = charBefore(editor, range);
    const payload =
      previous && !/\s/.test(previous) && !/^[.,!?;:।)\]}%]/.test(text)
        ? ` ${text}`
        : text;

    const node = document.createTextNode(payload);
    range.insertNode(node);
    range.setStartAfter(node);
    range.collapse(true);

    if (selection) {
      selection.removeAllRanges();
      selection.addRange(range);
    }
    caretRef.current = range.cloneRange();
    onInsert();
  }

  function stop() {
    activeRef.current = false;
    recognitionRef.current?.stop();
    setListening(false);
    setInterim("");
  }

  function start() {
    const Ctor = recognitionCtor();
    if (!Ctor || listening) return;

    const recognition = new Ctor();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = speechLanguage;

    setError(null);
    setInterim("");
    rememberCaret();

    recognition.onstart = () => setListening(true);

    recognition.onresult = (event) => {
      let pending = "";
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index];
        const transcript = result?.[0]?.transcript ?? "";
        if (result.isFinal) {
          const piece = transcript.trim();
          if (piece) insertText(piece);
        } else {
          pending += transcript;
        }
      }
      setInterim(pending.trim());
    };

    recognition.onerror = (event) => {
      // Chrome reports these while it keeps the session alive; `onend` handles them.
      if (event.error === "aborted") return;
      if (event.error === "no-speech") {
        setInterim("");
        return;
      }
      activeRef.current = false;
      setListening(false);
      setInterim("");
      setError(describeError(t, event.error));
    };

    recognition.onend = () => {
      setInterim("");
      if (!activeRef.current) {
        setListening(false);
        return;
      }
      // Chrome ends its session after a pause even in continuous mode.
      try {
        recognition.start();
      } catch {
        activeRef.current = false;
        setListening(false);
      }
    };

    recognitionRef.current = recognition;
    activeRef.current = true;
    try {
      recognition.start();
    } catch {
      activeRef.current = false;
      setError(
        t("Voice typing could not start. Reload the page and try again."),
      );
    }
  }

  return (
    <>
      <div className="ml-auto flex items-center gap-1">
        <div
          role="group"
          aria-label={t("Voice typing language")}
          className="inline-flex rounded-full bg-white/60 p-0.5"
        >
          {RECOGNITION_LANGUAGES.map((option) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={speechLanguage === option.value}
              title={t("Dictate in {language}", {
                language: t.text(option.label),
              })}
              disabled={listening}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                chosenRef.current = true;
                setSpeechLanguage(option.value);
              }}
              className={cn(
                "rounded-full px-2 py-1 text-[11px] font-medium transition",
                speechLanguage === option.value
                  ? "bg-white text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
                listening && "cursor-not-allowed opacity-50",
              )}
            >
              {t.text(option.label)}
            </button>
          ))}
        </div>
        <button
          type="button"
          title={
            listening
              ? t("Stop dictating")
              : t("Dictate in {language}", {
                  language:
                    speechLanguage === "bn-BD" ? t("Bangla") : t("English"),
                })
          }
          aria-label={listening ? t("Stop dictating") : t("Dictate")}
          aria-pressed={listening}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => (listening ? stop() : start())}
          className={cn(
            "flex h-8 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium transition",
            listening
              ? "bg-destructive/10 text-destructive"
              : "text-muted-foreground hover:bg-white hover:text-foreground",
          )}
        >
          {listening ? (
            <span className="relative flex size-2">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-destructive/60" />
              <span className="relative inline-flex size-2 rounded-full bg-destructive" />
            </span>
          ) : (
            <Mic className="size-4" />
          )}
          {listening ? t("Listening") : t("Voice")}
        </button>
      </div>
      {listening ? (
        <p
          aria-live="polite"
          className="w-full px-2 pb-1 pt-0.5 text-xs text-muted-foreground"
        >
          {interim || t("Listening… speak naturally, then tap Stop.")}
        </p>
      ) : null}
      {error ? (
        <p className="w-full px-2 pb-1 pt-0.5 text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </>
  );
}

function preferredAudioType() {
  if (typeof MediaRecorder === "undefined") return "";
  for (const type of [
    "audio/webm;codecs=opus",
    "audio/ogg;codecs=opus",
    "audio/webm",
    "audio/mp4",
  ]) {
    if (MediaRecorder.isTypeSupported(type)) return type;
  }
  return "";
}

/** Server-side transcription for browsers without Web Speech (e.g. Firefox). */
function RecorderButton({
  editorRef,
  onInsert,
  language,
}: {
  editorRef: React.RefObject<HTMLDivElement | null>;
  onInsert: () => void;
  language: VoiceLanguage;
}) {
  const t = useT();
  const [supported, setSupported] = React.useState(false);
  const [recording, setRecording] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const recorderRef = React.useRef<MediaRecorder | null>(null);
  const chunksRef = React.useRef<Blob[]>([]);
  const streamRef = React.useRef<MediaStream | null>(null);
  const timerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  // Where the caret sat when dictation started; recording moves focus away, so
  // the selection has to be captured up front to insert at the same spot.
  const caretRef = React.useRef<Range | null>(null);

  React.useEffect(() => {
    setSupported(
      typeof MediaRecorder !== "undefined" &&
        Boolean(navigator.mediaDevices?.getUserMedia),
    );
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      if (recorderRef.current?.state === "recording") recorderRef.current.stop();
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  function stopStream() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }

  function rememberCaret() {
    const editor = editorRef.current;
    const selection = window.getSelection();
    if (!editor || !selection || selection.rangeCount === 0) {
      caretRef.current = null;
      return;
    }
    const range = selection.getRangeAt(0);
    caretRef.current = editor.contains(range.startContainer)
      ? range.cloneRange()
      : null;
  }

  async function start() {
    setError(null);
    rememberCaret();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const type = preferredAudioType();
      const recorder = type
        ? new MediaRecorder(stream, { mimeType: type })
        : new MediaRecorder(stream);
      chunksRef.current = [];

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        if (timerRef.current) clearTimeout(timerRef.current);
        stopStream();
        void upload(
          new Blob(chunksRef.current, {
            type: recorder.mimeType || "audio/webm",
          }),
        );
      };

      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
      timerRef.current = setTimeout(() => {
        if (recorder.state === "recording") recorder.stop();
        setRecording(false);
      }, MAX_RECORDING_SECONDS * 1000);
    } catch {
      stopStream();
      setRecording(false);
      setError(
        t(
          "The microphone could not be started. Check your browser's microphone permission.",
        ),
      );
    }
  }

  function stop() {
    if (recorderRef.current?.state === "recording") {
      recorderRef.current.stop();
    }
    setRecording(false);
  }

  async function upload(blob: Blob) {
    if (blob.size === 0) {
      setError(t("That recording was empty. Try again."));
      return;
    }

    setBusy(true);
    try {
      const formData = new FormData();
      formData.append("audio", blob, "dictation.webm");
      formData.append("language", language);
      const result = await transcribeVoice(formData);
      if (!result.ok) {
        setError(t.text(result.error));
        return;
      }

      const editor = editorRef.current;
      if (!editor) return;
      editor.focus();

      const selection = window.getSelection();
      const caret = caretRef.current;
      const target = document.createRange();
      if (caret && editor.contains(caret.startContainer)) {
        target.setStart(caret.startContainer, caret.startOffset);
        target.setEnd(caret.endContainer, caret.endOffset);
      } else {
        target.selectNodeContents(editor);
        target.collapse(false);
      }
      if (selection) {
        selection.removeAllRanges();
        selection.addRange(target);
      }
      caretRef.current = null;

      const previous = charBefore(editor, target);
      const text =
        previous &&
        !/\s/.test(previous) &&
        !/^[.,!?;:।)\]}%]/.test(result.text)
          ? ` ${result.text}`
          : result.text;

      if (!document.execCommand("insertText", false, text)) {
        editor.append(document.createTextNode(text));
      }
      onInsert();
    } catch {
      setError(
        t(
          "The recording could not be sent. Check the connection and try again.",
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  if (!supported) return null;

  return (
    <>
      <button
        type="button"
        title={
          recording
            ? t("Stop and transcribe")
            : t("Dictate in Bangla or English")
        }
        aria-label={recording ? t("Stop recording") : t("Dictate")}
        aria-pressed={recording}
        disabled={busy}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => (recording ? stop() : void start())}
        className={cn(
          "ml-auto flex h-8 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium transition",
          recording
            ? "bg-destructive/10 text-destructive"
            : "text-muted-foreground hover:bg-white hover:text-foreground",
          busy && "opacity-60",
        )}
      >
        {busy ? (
          <Loader2 className="size-4 animate-spin" />
        ) : recording ? (
          <Square className="size-3.5 fill-current" />
        ) : (
          <Mic className="size-4" />
        )}
        {busy ? t("Transcribing…") : recording ? t("Stop") : t("Voice")}
      </button>
      {error ? (
        <p className="w-full px-2 pb-1 pt-0.5 text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </>
  );
}
