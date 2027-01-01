import test from "node:test";
import assert from "node:assert/strict";
import { handleTranscript, type ApiResponse } from "../api/transcript.ts";

function makeRes() {
  let statusCode = 200;
  let body: unknown = null;
  const headers: Record<string, string> = {};
  const res: ApiResponse = {
    status(code: number) {
      statusCode = code;
      return res;
    },
    setHeader(name: string, value: string) {
      headers[name] = value;
    },
    json(payload: unknown) {
      body = payload;
    },
  };
  return {
    res,
    get statusCode() {
      return statusCode;
    },
    get body() {
      return body;
    },
    headers,
  };
}

test("rejects non-POST requests with 405", async () => {
  const out = makeRes();
  await handleTranscript({ method: "GET" }, out.res);
  assert.equal(out.statusCode, 405);
  assert.equal(out.headers.Allow, "POST");
});

test("returns 500 when OPENROUTER_API_KEY is missing", async () => {
  const prev = process.env.OPENROUTER_API_KEY;
  delete process.env.OPENROUTER_API_KEY;
  try {
    const out = makeRes();
    await handleTranscript({ method: "POST", body: { text: "hello" } }, out.res);
    assert.equal(out.statusCode, 500);
    assert.deepEqual(out.body, { error: "Server is missing OPENROUTER_API_KEY configuration." });
  } finally {
    if (prev !== undefined) process.env.OPENROUTER_API_KEY = prev;
  }
});

test("validates transcript text and action", async () => {
  const prev = process.env.OPENROUTER_API_KEY;
  process.env.OPENROUTER_API_KEY = "sk-or-test-secret";
  try {
    const emptyOut = makeRes();
    await handleTranscript({ method: "POST", body: { text: "   " } }, emptyOut.res);
    assert.equal(emptyOut.statusCode, 400);

    const badActionOut = makeRes();
    await handleTranscript({ method: "POST", body: { text: "שלום", action: "translate" } }, badActionOut.res);
    assert.equal(badActionOut.statusCode, 400);
  } finally {
    if (prev === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = prev;
  }
});

test("calls OpenRouter with google/gemma-4-31b-it:free and never exposes the API key", async () => {
  const prev = process.env.OPENROUTER_API_KEY;
  process.env.OPENROUTER_API_KEY = "sk-or-test-secret-123";
  let capturedUrl = "";
  let capturedInit: RequestInit | undefined;

  const mockFetch = (async (url: string | URL | Request, init?: RequestInit) => {
    capturedUrl = String(url);
    capturedInit = init;
    return new Response(
      JSON.stringify({
        model: "google/gemma-4-31b-it:free",
        choices: [{ message: { content: "סיכום קצר של השיחה." } }],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  }) as typeof fetch;

  try {
    const out = makeRes();
    await handleTranscript(
      {
        method: "POST",
        headers: { origin: "https://tamlil.vercel.app" },
        body: { text: "דובר 1: שלום לכולם", action: "summarize", lang: "he" },
      },
      out.res,
      mockFetch,
    );

    assert.equal(out.statusCode, 200);
    assert.equal(capturedUrl, "https://openrouter.ai/api/v1/chat/completions");
    const reqHeaders = capturedInit?.headers as Record<string, string>;
    assert.equal(reqHeaders.Authorization, "Bearer sk-or-test-secret-123");

    const sentBody = JSON.parse(String(capturedInit?.body)) as { model: string; messages: Array<{ role: string; content: string }> };
    assert.equal(sentBody.model, "google/gemma-4-31b-it:free");
    assert.equal(sentBody.messages[1].content, "דובר 1: שלום לכולם");

    assert.deepEqual(out.body, {
      result: "סיכום קצר של השיחה.",
      model: "google/gemma-4-31b-it:free",
    });
    assert.equal(JSON.stringify(out.body).includes("sk-or-test-secret-123"), false);
  } finally {
    if (prev === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = prev;
  }
});

test("falls back to google/gemma-4-26b-a4b-it:free when 31B provider errors", async () => {
  const prev = process.env.OPENROUTER_API_KEY;
  process.env.OPENROUTER_API_KEY = "sk-or-test-secret-123";
  const triedModels: string[] = [];

  const mockFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    const parsed = JSON.parse(String(init?.body)) as { model: string };
    triedModels.push(parsed.model);
    if (parsed.model === "google/gemma-4-31b-it:free") {
      return new Response(
        JSON.stringify({ error: { message: "Provider returned error" } }),
        { status: 502, headers: { "Content-Type": "application/json" } },
      );
    }
    return new Response(
      JSON.stringify({
        model: "google/gemma-4-26b-a4b-it:free",
        choices: [{ message: { content: "סיכום מתוך מודל הגיבוי." } }],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  }) as typeof fetch;

  try {
    const out = makeRes();
    await handleTranscript(
      {
        method: "POST",
        body: { text: "שלום עולם", action: "summarize", lang: "he" },
      },
      out.res,
      mockFetch,
    );

    assert.equal(out.statusCode, 200);
    assert.deepEqual(triedModels, ["google/gemma-4-31b-it:free", "google/gemma-4-26b-a4b-it:free"]);
    assert.deepEqual(out.body, {
      result: "סיכום מתוך מודל הגיבוי.",
      model: "google/gemma-4-26b-a4b-it:free",
    });
  } finally {
    if (prev === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = prev;
  }
});
