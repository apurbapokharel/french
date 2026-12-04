import type { components } from "./api/schema";

export type Health = components["schemas"]["Health"];
export type HealthStatus = Health["status"];
export type Transcription = components["schemas"]["Transcription"];
export type TranscribedWord = components["schemas"]["Word"];
export type ApiErrorCode = components["schemas"]["Error"]["code"];
export type Score = components["schemas"]["Score"];
export type ExpectedWord = components["schemas"]["ExpectedWord"];

export const AI_BASE_URL = "http://127.0.0.1:8765";

const AUDIO_TIMEOUT_MS = 60000;

/**
 * Ask the local AI server for its health.
 *
 * @param timeoutMs how long to wait before giving up
 * @returns the health response, or null when the server is unreachable or answers with an error
 */
export async function fetchHealth(timeoutMs = 2000): Promise<Health | null> {
  try {
    const res = await fetch(`${AI_BASE_URL}/v1/health`, {
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    return (await res.json()) as Health;
  } catch {
    return null;
  }
}

/**
 * The server's loading state, also for servers older than API 1.1.0, which only report ready.
 *
 * @param health a health response
 * @returns loading, ready or error
 */
export function healthStatus(health: Health): HealthStatus {
  return health.status ?? (health.ready ? "ready" : "loading");
}

export type ApiResult<T> =
  | { ok: true; value: T }
  | { ok: false; code: ApiErrorCode | "server_unreachable" | "unexpected_response" };
export type ApiFailureCode = Extract<ApiResult<unknown>, { ok: false }>["code"];

async function postAudio<T>(path: string, audio: Blob): Promise<ApiResult<T>> {
  let res: Response;
  try {
    res = await fetch(`${AI_BASE_URL}${path}`, {
      method: "POST",
      headers: { "Content-Type": audio.type || "application/octet-stream" },
      body: audio,
      signal: AbortSignal.timeout(AUDIO_TIMEOUT_MS),
    });
  } catch {
    return { ok: false, code: "server_unreachable" };
  }
  try {
    const body = await res.json();
    if (res.ok) return { ok: true, value: body as T };
    const code = (body as Partial<components["schemas"]["Error"]>).code;
    return { ok: false, code: code ?? "unexpected_response" };
  } catch {
    return { ok: false, code: "unexpected_response" };
  }
}

/**
 * Send a recording to the local AI server and get back what it heard.
 *
 * @param audio the recording; its type becomes the request's Content-Type
 * @returns the transcription, or an error code: one of the server's codes, server_unreachable when the
 *   request failed or timed out, or unexpected_response when the server answered with something else
 */
export function transcribe(audio: Blob): Promise<ApiResult<Transcription>> {
  return postAudio("/v1/transcribe", audio);
}

/**
 * Send a recording of an expected sentence to the local AI server and get back its score.
 *
 * @param audio the recording; its type becomes the request's Content-Type
 * @param expected the sentence the learner was asked to say
 * @returns the score with the word-by-word result, or an error code as for transcribe
 */
export function score(audio: Blob, expected: string): Promise<ApiResult<Score>> {
  return postAudio(`/v1/score?${new URLSearchParams({ expected })}`, audio);
}
