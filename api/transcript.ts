export type TranscriptAction = "summarize" | "cleanup";

export interface TranscriptRequestBody {
  text?: unknown;
  action?: unknown;
  lang?: unknown;
}

export interface ApiRequest {
  method?: string;
  body?: unknown;
  headers?: Record<string, string | string[] | undefined>;
}

export interface ApiResponse {
  status(code: number): ApiResponse;
  setHeader(name: string, value: string): void;
  json(payload: unknown): void;
}

const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
const GEMMA4_MODELS = ["google/gemma-4-31b-it:free", "google/gemma-4-26b-a4b-it:free"] as const;
const MAX_TEXT_LENGTH = 100_000;

function systemPrompt(action: TranscriptAction, lang: string): string {
  const isHebrew = lang === "he";
  if (action === "cleanup") {
    return isHebrew
      ? "אתה עורך לשוני מקצועי. תקן שגיאות כתיב, פיסוק וחלוקה לפסקאות בתמלול הבא, תוך שמירה מדויקת על המשמעות, השפה והדוברים. החזר רק את הטקסט המתוקן ללא הקדמות."
      : "You are a professional copy editor. Fix punctuation, spelling, capitalization, and paragraph breaks in the following transcript while preserving the original meaning, language, and speaker labels. Return only the cleaned transcript.";
  }
  return isHebrew
    ? "סכם את התמלול הבא בצורה ברורה ותמציתית בעברית (או בשפת התמלול אם אינו בעברית), כולל נקודות עיקריות והחלטות או משימות אם ישנן."
    : "Summarize the following transcript clearly and concisely in the transcript's language, highlighting key points and any action items.";
}

function headerValue(headers: ApiRequest["headers"], name: string): string | undefined {
  const raw = headers?.[name] ?? headers?.[name.toLowerCase()];
  return Array.isArray(raw) ? raw[0] : raw;
}

async function parseBody(req: ApiRequest): Promise<TranscriptRequestBody> {
  if (req.body && typeof req.body === "object") {
    return req.body as TranscriptRequestBody;
  }
  if (typeof req.body === "string") {
    return JSON.parse(req.body) as TranscriptRequestBody;
  }
  return {};
}

export async function handleTranscript(
  req: ApiRequest,
  res: ApiResponse,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) {
    res.status(500).json({ error: "Server is missing OPENROUTER_API_KEY configuration." });
    return;
  }

  let body: TranscriptRequestBody;
  try {
    body = await parseBody(req);
  } catch {
    res.status(400).json({ error: "Invalid JSON request body." });
    return;
  }

  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (!text) {
    res.status(400).json({ error: "Transcript text is required." });
    return;
  }
  if (text.length > MAX_TEXT_LENGTH) {
    res.status(400).json({ error: "Transcript text exceeds maximum allowed length." });
    return;
  }

  const actionRaw = body.action === undefined ? "summarize" : body.action;
  if (actionRaw !== "summarize" && actionRaw !== "cleanup") {
    res.status(400).json({ error: "Invalid action. Expected 'summarize' or 'cleanup'." });
    return;
  }

  const lang = typeof body.lang === "string" && body.lang.trim() ? body.lang.trim() : "he";
  const referer = headerValue(req.headers, "origin") || headerValue(req.headers, "referer") || "https://tamlil.vercel.app";
  const messages = [
    { role: "system", content: systemPrompt(actionRaw, lang) },
    { role: "user", content: text },
  ];

  let lastStatus = 502;
  let lastError = "Failed to reach OpenRouter.";

  for (const model of GEMMA4_MODELS) {
    try {
      const upstream = await fetchImpl(OPENROUTER_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "HTTP-Referer": referer,
          "X-Title": "HaKaldan",
        },
        body: JSON.stringify({
          model,
          temperature: 0.3,
          messages,
        }),
      });

      const data = (await upstream.json().catch(() => null)) as {
        model?: string;
        choices?: Array<{ message?: { content?: string } }>;
        error?: { message?: string; metadata?: { raw?: string } };
      } | null;

      if (!upstream.ok) {
        const rawDetail = data?.error?.metadata?.raw;
        const msg = data?.error?.message || `OpenRouter request failed (${upstream.status})`;
        lastStatus = upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502;
        lastError = rawDetail && msg === "Provider returned error" ? `${msg}: ${rawDetail}` : msg;
        if (upstream.status === 401 || upstream.status === 403 || upstream.status === 400) {
          break;
        }
        continue;
      }

      const content = data?.choices?.[0]?.message?.content?.trim();
      if (!content) {
        lastStatus = 502;
        lastError = "OpenRouter returned an empty response.";
        continue;
      }

      res.status(200).json({
        result: content,
        model: data?.model || model,
      });
      return;
    } catch {
      lastStatus = 502;
      lastError = "Failed to reach OpenRouter.";
    }
  }

  res.status(lastStatus).json({ error: lastError });
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  await handleTranscript(req, res);
}
