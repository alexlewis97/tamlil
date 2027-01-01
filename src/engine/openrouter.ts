import type { UiLang } from "../i18n";

export type TranscriptAction = "summarize" | "cleanup";

export interface ProcessTranscriptResponse {
  result: string;
  model: string;
}

export async function processTranscript(
  text: string,
  action: TranscriptAction,
  lang: UiLang,
): Promise<ProcessTranscriptResponse> {
  const res = await fetch("/api/transcript", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, action, lang }),
  });

  const data = (await res.json().catch(() => null)) as
    | (ProcessTranscriptResponse & { error?: string })
    | { error?: string }
    | null;

  if (!res.ok) {
    throw new Error(data?.error || `Request failed (${res.status})`);
  }

  if (!data || !("result" in data) || typeof data.result !== "string") {
    throw new Error("Invalid response from server");
  }

  return {
    result: data.result,
    model: data.model || "google/gemma-4-31b-it:free",
  };
}
