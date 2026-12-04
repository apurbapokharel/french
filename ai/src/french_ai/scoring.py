import re
import unicodedata
from dataclasses import dataclass
from typing import Literal

METHOD = "word-align-1"
WORD = re.compile(r"[\w']+")

Status = Literal["correct", "substituted", "missed"]


@dataclass(frozen=True)
class ExpectedResult:
    word: str
    status: Status
    heard: str | None


@dataclass(frozen=True)
class ExtraResult:
    word: str
    position: int


@dataclass(frozen=True)
class WordScore:
    score: int
    expected: list[ExpectedResult]
    extra: list[ExtraResult]


def key(word: str) -> str:
    """Normalize a word for comparison.

    Args:
        word: one word, already without punctuation.

    Returns:
        The word in lower case with its accents removed.
    """
    decomposed = unicodedata.normalize("NFD", word.lower())
    return "".join(char for char in decomposed if not unicodedata.combining(char))


def tokens(text: str) -> list[tuple[str, str]]:
    """Split a sentence into words.

    Args:
        text: a French sentence, with any punctuation.

    Returns:
        Each word as written, without punctuation and with hyphenated words split
        and apostrophes made straight, paired with its comparison key.
    """
    words = (word.strip("'") for word in WORD.findall(text.replace("’", "'")))
    return [(word, key(word)) for word in words if word]


def score_words(expected_text: str, heard_text: str) -> WordScore:
    """Align what was heard with what was expected, word by word (Levenshtein).

    Args:
        expected_text: the sentence the learner was asked to say.
        heard_text: the transcript of what they said.

    Returns:
        100 × correct expected words ÷ all expected words, each expected word with
        its result, and the heard words that match no expected word.

    Raises:
        ValueError: when expected_text has no words.
    """
    expected = tokens(expected_text)
    heard = tokens(heard_text)
    if not expected:
        raise ValueError("expected sentence has no words")
    n, m = len(expected), len(heard)

    def same(i: int, j: int) -> bool:
        return expected[i - 1][1] == heard[j - 1][1]

    cost = [[0] * (m + 1) for _ in range(n + 1)]
    for i in range(n + 1):
        cost[i][0] = i
    for j in range(m + 1):
        cost[0][j] = j
    for i in range(1, n + 1):
        for j in range(1, m + 1):
            cost[i][j] = min(
                cost[i - 1][j - 1] + (0 if same(i, j) else 1),
                cost[i - 1][j] + 1,
                cost[i][j - 1] + 1,
            )

    results: list[ExpectedResult] = []
    extras: list[ExtraResult] = []
    i, j = n, m
    while i > 0 or j > 0:
        if i > 0 and j > 0 and cost[i][j] == cost[i - 1][j - 1] + (0 if same(i, j) else 1):
            status: Status = "correct" if same(i, j) else "substituted"
            results.append(ExpectedResult(expected[i - 1][0], status, heard[j - 1][0]))
            i, j = i - 1, j - 1
        elif i > 0 and cost[i][j] == cost[i - 1][j] + 1:
            results.append(ExpectedResult(expected[i - 1][0], "missed", None))
            i -= 1
        else:
            extras.append(ExtraResult(heard[j - 1][0], i))
            j -= 1
    results.reverse()
    extras.reverse()

    correct = sum(result.status == "correct" for result in results)
    return WordScore(round(100 * correct / n), results, extras)
