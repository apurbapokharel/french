from dataclasses import dataclass
from typing import Protocol

import numpy as np
from faster_whisper import WhisperModel


@dataclass(frozen=True)
class TimedWord:
    word: str
    start: float
    end: float
    probability: float | None


class Engine(Protocol):
    name: str
    model: str

    def load(self) -> None:
        """Download the model if needed and load it into memory."""
        ...

    def transcribe(self, samples: np.ndarray) -> tuple[str, list[TimedWord]]:
        """Transcribe French speech.

        Args:
            samples: float32 mono samples at 16 kHz.

        Returns:
            The full transcript, and its words with timings in seconds.
        """
        ...


class FasterWhisperEngine:
    name = "faster-whisper"

    def __init__(self, model: str = "small") -> None:
        self.model = model
        self._whisper: WhisperModel | None = None

    def load(self) -> None:
        """Download the model on first use and load it on the CPU with int8 weights."""
        self._whisper = WhisperModel(self.model, device="cpu", compute_type="int8")

    def transcribe(self, samples: np.ndarray) -> tuple[str, list[TimedWord]]:
        """Transcribe French speech with free decoding.

        Args:
            samples: float32 mono samples at 16 kHz.

        Returns:
            The full transcript, and its words with timings in seconds and
            the decoder's confidence in each word.

        Raises:
            RuntimeError: when load() has not finished.
        """
        if self._whisper is None:
            raise RuntimeError("model is not loaded")
        segments, _ = self._whisper.transcribe(
            samples,
            language="fr",
            task="transcribe",
            word_timestamps=True,
            vad_filter=True,
        )
        segments = list(segments)
        text = "".join(segment.text for segment in segments)
        words = [
            TimedWord(word.word, word.start, word.end, word.probability)
            for segment in segments
            for word in segment.words or []
        ]
        return text, words
