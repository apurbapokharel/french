import { fill, h } from "./dom";
import type { Lesson } from "./content";
import type { Phrase } from "./content/types/lesson";
import {
  fetchHealth,
  healthStatus,
  score,
  transcribe,
  type ApiFailureCode,
  type ExpectedWord,
  type Score,
  type Transcription,
  type TranscribedWord,
} from "./ai";
import { pageSignal } from "./page";
import { drillScore, recordDrillScore } from "./progress";
import { recordingSupported, startRecording, type RecorderError, type Recording } from "./recorder";
import { stopSpeaking } from "./speech";
import { frenchItem } from "./ui";

const MAX_RECORDING_MS = 20000;
const SETUP_HREF = "#/setup";

let active: { recording: Recording; reset: () => void } | null = null;
const playbackUrls = new Set<string>();

const ERROR_TEXT: Record<ApiFailureCode | RecorderError, string> = {
  audio_decode_failed: "The local AI couldn't read the recording. Try recording again.",
  audio_too_long: "That recording was too long. Keep it under 30 seconds.",
  model_not_ready: "The local AI is still loading its speech model. Try again in a moment.",
  engine_error: "Something went wrong inside the local AI. Try again, or restart french-ai serve.",
  expected_invalid: "This sentence has no words the local AI can compare with. Please report it as a mistake.",
  not_implemented: "The local AI can't do this yet. Update it to the latest version.",
  server_unreachable: "Couldn't reach the local AI. Check that french-ai serve is still running.",
  unexpected_response: "The local AI sent an answer this page doesn't understand. Update it to the latest version.",
  unsupported: "This browser can't record audio. Try a recent Chrome or Safari.",
  mic_denied: "Microphone access is blocked. Allow it for this site in the browser's settings, then try again.",
  mic_unavailable: "No microphone could be opened. Check that one is connected and not used by another app.",
};

function confidenceClass(probability: number | null): string {
  if (probability === null) return "word";
  if (probability >= 0.8) return "word high";
  if (probability >= 0.5) return "word mid";
  return "word low";
}

function heardWord(word: TranscribedWord): HTMLElement {
  const title =
    word.probability === null ? undefined : `The AI is ${Math.round(word.probability * 100)}% sure of this word`;
  return h("span", { class: confidenceClass(word.probability), title }, word.word);
}

function heardView(result: Transcription): HTMLElement {
  const text = result.text.trim();
  const words = result.words.length > 0 ? result.words.map(heardWord) : [text];
  return h(
    "div",
    { class: "heard" },
    h("p", {}, h("span", { class: "muted" }, "The AI heard: "), text ? h("span", { lang: "fr" }, ...words) : h("em", {}, "nothing")),
    h(
      "p",
      { class: "muted small" },
      `${result.model} on ${result.engine} · ${(result.processing_ms / 1000).toFixed(1)} s for ${result.audio_seconds.toFixed(1)} s of audio`,
    ),
  );
}

const WORD_TITLE: Record<ExpectedWord["status"], (word: ExpectedWord) => string> = {
  correct: () => "Heard",
  substituted: (word) => `Heard "${word.heard}" instead`,
  missed: () => "Not heard",
};

function expectedWordView(word: ExpectedWord): HTMLElement {
  return h(
    "span",
    { class: `expected ${word.status}`, title: WORD_TITLE[word.status](word) },
    word.word,
    word.status === "substituted" && h("span", { class: "instead" }, word.heard),
  );
}

function extraWordsView(result: Score): HTMLElement | null {
  if (result.extra_words.length === 0) return null;
  const where = (position: number) => {
    if (position === 0) return "at the start";
    if (position >= result.expected_words.length) return "at the end";
    return `after "${result.expected_words[position - 1].word}"`;
  };
  return h(
    "p",
    { class: "muted small" },
    "Also heard: ",
    ...result.extra_words.flatMap((extra, i) => [
      i > 0 ? ", " : "",
      h("span", { lang: "fr" }, `"${extra.word}"`),
      ` ${where(extra.position)}`,
    ]),
  );
}

function scoreView(result: Score): HTMLElement {
  return h(
    "div",
    { class: "score-result" },
    h("p", { class: "score-line" }, h("strong", {}, `Score: ${result.score}`), " / 100"),
    h("p", { class: "expected-words", lang: "fr" }, ...result.expected_words.map(expectedWordView)),
    extraWordsView(result),
  );
}

function playbackButton(audio: Blob): { button: HTMLElement; url: string } {
  const url = URL.createObjectURL(audio);
  playbackUrls.add(url);
  const button = h(
    "button",
    {
      type: "button",
      class: "playback",
      onclick: () => {
        stopSpeaking();
        new Audio(url).play();
      },
    },
    "▶ My recording",
  );
  return { button, url };
}

function revokePlayback(url: string | null): void {
  if (!url) return;
  URL.revokeObjectURL(url);
  playbackUrls.delete(url);
}

/**
 * A record button and the place where the result appears. Only one recording runs at a time.
 *
 * @param expected the sentence the learner should say; when given, the recording is scored against it,
 *   otherwise the output shows only what the local AI heard
 * @param onScore called with each score
 * @returns the button and the output element, for the caller to place
 */
export function recordControls(
  expected?: string,
  onScore?: (result: Score) => void,
): { button: HTMLButtonElement; output: HTMLElement } {
  const output = h("div", { class: "drill-output", "aria-live": "polite" });
  const button = h("button", { type: "button", class: "record" }, "● Record");
  let state: "idle" | "starting" | "recording" | "sending" = "idle";
  let playbackUrl: string | null = null;

  const reset = () => {
    state = "idle";
    button.textContent = "● Record";
    button.disabled = false;
    button.classList.remove("recording");
  };

  const send = async (audio: Blob) => {
    state = "sending";
    button.disabled = true;
    button.textContent = "Listening…";
    button.classList.remove("recording");
    fill(output, h("p", { class: "muted" }, "The local AI is working out what you said…"));
    revokePlayback(playbackUrl);
    const { button: playback, url } = playbackButton(audio);
    playbackUrl = url;
    if (expected === undefined) {
      const result = await transcribe(audio);
      if (pageSignal().aborted) return;
      fill(output, playback, result.ok ? heardView(result.value) : h("p", { class: "notice" }, ERROR_TEXT[result.code]));
    } else {
      const result = await score(audio, expected);
      if (pageSignal().aborted) return;
      if (result.ok) onScore?.(result.value);
      fill(
        output,
        playback,
        ...(result.ok
          ? [scoreView(result.value), heardView(result.value.transcription)]
          : [h("p", { class: "notice" }, ERROR_TEXT[result.code])]),
      );
    }
    reset();
  };

  button.addEventListener("click", async () => {
    if (state === "recording" && active) {
      const { recording } = active;
      active = null;
      await send(await recording.stop());
      return;
    }
    if (state !== "idle") return;
    if (active) {
      active.recording.cancel();
      active.reset();
      active = null;
    }
    stopSpeaking();
    state = "starting";
    button.disabled = true;
    const recording = await startRecording(MAX_RECORDING_MS, (audio) => {
      if (active?.recording !== recording) return;
      active = null;
      send(audio);
    });
    if (typeof recording === "string") {
      fill(output, h("p", { class: "notice" }, ERROR_TEXT[recording]));
      reset();
      return;
    }
    if (pageSignal().aborted) {
      recording.cancel();
      return;
    }
    active = { recording, reset };
    state = "recording";
    button.disabled = false;
    button.textContent = "■ Stop";
    button.classList.add("recording");
    fill(output, h("p", { class: "muted" }, "Recording… speak, then press Stop."));
  });

  return { button, output };
}

function bestText(lessonId: string, index: number): string {
  const saved = drillScore(lessonId, index);
  return saved ? `Best ${saved.best} · last ${saved.last}` : "";
}

function drillRow(lessonId: string, drill: Phrase, index: number): HTMLElement {
  const best = h("span", { class: "drill-best muted small" }, bestText(lessonId, index));
  const { button, output } = recordControls(drill.fr, (result) => {
    recordDrillScore(lessonId, index, result.method, result.score);
    best.textContent = bestText(lessonId, index);
  });
  return h(
    "li",
    { class: "drill" },
    frenchItem(drill.fr, drill.uncertain),
    h("span", { class: "en" }, drill.en),
    h("div", { class: "drill-actions" }, button, best),
    output,
  );
}

/**
 * A notice about the local AI's state, empty when it's ready. Checks the server once.
 *
 * @returns the notice element
 */
export function serverNotice(): HTMLElement {
  const notice = h("div", { class: "drill-server", role: "status" }, h("p", { class: "muted" }, "Checking the local AI…"));
  fetchHealth().then((health) => {
    if (pageSignal().aborted) return;
    if (!health) {
      fill(
        notice,
        h(
          "p",
          { class: "notice" },
          "Speaking drills need the local AI, a small program you run on your own computer so your voice never leaves it. It isn't running right now. ",
          h("a", { href: SETUP_HREF }, "Set it up"),
          ". You can still listen to every sentence and say it out loud.",
        ),
      );
      return;
    }
    const status = healthStatus(health);
    if (status === "loading") {
      fill(
        notice,
        h(
          "p",
          { class: "notice" },
          "The local AI is running but still loading its speech model. The first start downloads it once (about 480 MB).",
        ),
      );
    } else if (status === "error") {
      fill(
        notice,
        h(
          "p",
          { class: "notice" },
          `The local AI couldn't load its speech model${health.error ? `: ${health.error}` : ""}. Restart french-ai serve, and check your internet connection if this is its first start. `,
          h("a", { href: SETUP_HREF }, "Setup help"),
        ),
      );
    } else {
      fill(notice);
    }
  });
  return notice;
}

/**
 * Throw away any running recording when the learner leaves the page.
 */
export function stopRecordingOnLeave(): void {
  pageSignal().addEventListener(
    "abort",
    () => {
      active?.recording.cancel();
      active = null;
      playbackUrls.forEach((url) => URL.revokeObjectURL(url));
      playbackUrls.clear();
    },
    { once: true },
  );
}

/**
 * The repeat-after-me drills of a lesson: listen to each sentence, record it, and see what the local AI heard.
 *
 * @param lesson the lesson whose drills to show
 * @returns the section element
 */
export function drillSection(lesson: Lesson): HTMLElement {
  stopRecordingOnLeave();
  return h(
    "section",
    { class: "drills" },
    h("h3", {}, "Speak"),
    h(
      "p",
      { class: "muted" },
      "Listen to a sentence, press Record, say it, then press Stop. The local AI scores how many of the words it recognised: green was heard, orange was heard as another word, red wasn't heard. It checks your words, not your accent. Your recording is processed only on your computer and is never saved.",
    ),
    recordingSupported ? serverNotice() : h("p", { class: "notice" }, ERROR_TEXT.unsupported),
    h("ol", { class: "drill-list" }, ...lesson.drills.map((drill, i) => drillRow(lesson.id, drill, i))),
  );
}
