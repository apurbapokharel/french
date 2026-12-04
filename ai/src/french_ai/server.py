import io
import threading
import time
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from enum import Enum
from typing import Literal

import numpy as np
from fastapi import FastAPI, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from faster_whisper import decode_audio
from pydantic import BaseModel

from french_ai import ALLOWED_ORIGINS, API_VERSION, SERVER_VERSION
from french_ai.engines import Engine, FasterWhisperEngine
from french_ai.scoring import METHOD, score_words, tokens

SAMPLE_RATE = 16000
MAX_AUDIO_SECONDS = 30
MAX_EXPECTED_CHARS = 500


class Status(Enum):
    READY = "ready"
    LOADING = "loading"
    ERROR = "error"


class Health(BaseModel):
    server_version: str
    api_version: str
    engine: str | None
    model: str | None
    ready: bool
    status: Status
    error: str | None


class Word(BaseModel):
    word: str
    start: float
    end: float
    probability: float | None


class Transcription(BaseModel):
    text: str
    words: list[Word]
    audio_seconds: float
    model: str
    engine: str
    processing_ms: int


class ExpectedWord(BaseModel):
    word: str
    status: Literal["correct", "substituted", "missed"]
    heard: str | None


class ExtraWord(BaseModel):
    word: str
    position: int


class Score(BaseModel):
    method: str
    score: int
    expected_words: list[ExpectedWord]
    extra_words: list[ExtraWord]
    transcription: Transcription


class LoadState:
    def __init__(self) -> None:
        self.status = Status.LOADING
        self.error: str | None = None


def load_engine(engine: Engine, state: LoadState) -> None:
    """Load the engine's model and record how it went.

    Args:
        engine: the engine to load.
        state: set to READY when loading succeeds, or to ERROR with the reason.
    """
    try:
        engine.load()
    except Exception as err:
        state.error = f"{type(err).__name__}: {err}"
        state.status = Status.ERROR
    else:
        state.status = Status.READY


class ApiError(Exception):
    def __init__(self, code: str, status: int, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.status = status
        self.message = message


def decode(body: bytes) -> np.ndarray:
    """Decode an uploaded recording.

    Args:
        body: the audio file's bytes, in any format ffmpeg reads.

    Returns:
        float32 mono samples at SAMPLE_RATE.

    Raises:
        ApiError: audio_decode_failed when the bytes can't be decoded or hold no audio,
            audio_too_long when the audio is longer than MAX_AUDIO_SECONDS.
    """
    try:
        samples = decode_audio(io.BytesIO(body), sampling_rate=SAMPLE_RATE)
    except Exception as err:
        raise ApiError(
            "audio_decode_failed", 400, f"could not decode audio: {err}"
        ) from err
    if samples.size == 0:
        raise ApiError("audio_decode_failed", 400, "audio contains no samples")
    if samples.size / SAMPLE_RATE > MAX_AUDIO_SECONDS:
        raise ApiError(
            "audio_too_long", 413, f"audio is longer than {MAX_AUDIO_SECONDS} s"
        )
    return samples


def check_expected(expected: str) -> None:
    """Check the sentence a recording is scored against.

    Args:
        expected: the expected sentence from the query string.

    Raises:
        ApiError: expected_invalid when it is empty, longer than MAX_EXPECTED_CHARS
            or has no words.
    """
    if not 1 <= len(expected) <= MAX_EXPECTED_CHARS or not tokens(expected):
        raise ApiError(
            "expected_invalid",
            400,
            f"expected must have 1 to {MAX_EXPECTED_CHARS} characters and at least one word",
        )


def create_app() -> FastAPI:
    """Build the API app.

    Returns:
        A FastAPI app serving the v1 API, with CORS limited to ALLOWED_ORIGINS
        and Chrome's private-network-access preflight answered.
    """
    engine: Engine = FasterWhisperEngine()
    state = LoadState()
    engine_lock = threading.Lock()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        threading.Thread(target=load_engine, args=(engine, state), daemon=True).start()
        yield

    app = FastAPI(
        title="French local AI server", version=API_VERSION, lifespan=lifespan
    )

    def run_transcription(body: bytes) -> Transcription:
        started = time.perf_counter()
        samples = decode(body)
        with engine_lock:
            try:
                text, words = engine.transcribe(samples)
            except Exception as err:
                raise ApiError(
                    "engine_error", 500, f"{type(err).__name__}: {err}"
                ) from err
        return Transcription(
            text=text,
            words=[Word(**vars(word)) for word in words],
            audio_seconds=samples.size / SAMPLE_RATE,
            model=engine.model,
            engine=engine.name,
            processing_ms=round((time.perf_counter() - started) * 1000),
        )

    def require_ready() -> None:
        if state.status != Status.READY:
            raise ApiError("model_not_ready", 503, f"model is {state.status.value}")

    @app.exception_handler(ApiError)
    async def api_error(request: Request, err: ApiError) -> JSONResponse:
        return JSONResponse(
            status_code=err.status, content={"code": err.code, "message": err.message}
        )

    @app.get("/v1/health", operation_id="getHealth")
    def health() -> Health:
        return Health(
            server_version=SERVER_VERSION,
            api_version=API_VERSION,
            engine=engine.name if state.status == Status.READY else None,
            model=engine.model if state.status == Status.READY else None,
            ready=state.status == Status.READY,
            status=state.status,
            error=state.error,
        )

    @app.post("/v1/transcribe", operation_id="transcribe")
    async def transcribe(request: Request) -> Transcription:
        require_ready()
        return await run_in_threadpool(run_transcription, await request.body())

    @app.post("/v1/score", operation_id="score")
    async def score(request: Request, expected: str = "") -> Score:
        require_ready()
        check_expected(expected)
        transcription = await run_in_threadpool(
            run_transcription, await request.body()
        )
        result = score_words(expected, transcription.text)
        return Score(
            method=METHOD,
            score=result.score,
            expected_words=[ExpectedWord(**vars(word)) for word in result.expected],
            extra_words=[ExtraWord(**vars(word)) for word in result.extra],
            transcription=transcription,
        )

    @app.post("/v1/pronunciation", operation_id="pronunciation")
    def pronunciation(expected: str = "") -> None:
        raise ApiError(
            "not_implemented", 501, "pronunciation feedback is not implemented yet"
        )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=ALLOWED_ORIGINS,
        allow_methods=["GET", "POST"],
        allow_headers=["*"],
        allow_private_network=True,
    )
    return app
