const MIME_TYPES = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm", "audio/ogg;codecs=opus"];

export const recordingSupported =
  typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined";

export type RecorderError = "unsupported" | "mic_denied" | "mic_unavailable";

export interface Recording {
  /** Stop recording; resolves with the audio, typed with the container the browser used. */
  stop(): Promise<Blob>;
  /** Stop recording and throw the audio away. */
  cancel(): void;
}

function pickMimeType(): string | undefined {
  return MIME_TYPES.find((type) => MediaRecorder.isTypeSupported(type));
}

/**
 * Start recording from the microphone. The browser asks for microphone permission the first time.
 *
 * @param maxMs the recording stops by itself after this many milliseconds
 * @param onAutoStop called with the audio when the recording stops by itself
 * @returns the running recording, or an error: unsupported when the browser can't record,
 *   mic_denied when permission was refused, mic_unavailable when no microphone could be opened
 */
export async function startRecording(
  maxMs: number,
  onAutoStop: (audio: Blob) => void,
): Promise<Recording | RecorderError> {
  if (!recordingSupported) return "unsupported";
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (err) {
    return err instanceof DOMException && err.name === "NotAllowedError" ? "mic_denied" : "mic_unavailable";
  }
  const mimeType = pickMimeType();
  const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
  const chunks: Blob[] = [];
  recorder.addEventListener("dataavailable", (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  });
  const finished = new Promise<Blob>((resolve) => {
    recorder.addEventListener("stop", () => {
      stream.getTracks().forEach((track) => track.stop());
      resolve(new Blob(chunks, { type: recorder.mimeType || mimeType || "" }));
    });
  });
  const timer = setTimeout(() => {
    if (recorder.state !== "inactive") {
      recorder.stop();
      finished.then(onAutoStop);
    }
  }, maxMs);
  recorder.start();
  return {
    stop() {
      clearTimeout(timer);
      if (recorder.state !== "inactive") recorder.stop();
      return finished;
    },
    cancel() {
      clearTimeout(timer);
      chunks.length = 0;
      if (recorder.state !== "inactive") recorder.stop();
    },
  };
}
