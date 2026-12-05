"""Live match results (P3-W15-S05, ADR-0033): the game server leaves each result in
Valkey (game:result:<id>) and pushes its id onto game:results; the relay here moves
ids onto the normal queue (match_finished, ADR-0010), and the stage records each result
once.

The result's shape mirrors services/game/match.go's `result`; both sides test against
services/game/testdata/match_finished.json. The queue message itself is codegen's
(packages/db/messages/match_finished.schema.json): the result's nesting is beyond it.
"""

import threading
from collections.abc import Callable
from datetime import datetime
from typing import Annotated, Literal, Protocol, Self
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator

from interval_jobs import log
from interval_jobs.ports import JobQueue


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class MatchAnswer(_Strict):
    # A live sprint plays up to 60 (Q-P3-23; owner, 2026-12-05: was 30 in 60 s)
    round: int = Field(ge=1, le=60)
    question_id: int = Field(ge=1)
    choice: int | None = Field(ge=0, le=3)
    correct: bool | None
    ms: int | None = Field(ge=0)


class FairPlaySignal(_Strict):
    """P3-W18-S02 (§6.9, Q-P3-20): an answer under 400 ms after its question arrived
    (compensated; ms set), or a focus change while a question was live. P5-W31-S04a
    (Q-P5-17), a battle's: a paste of `chars` characters from outside the player's code,
    or an away of `ms`; its round is the battle's minute."""

    # P5-W33 (Q-P5-20): "similar", the human mode's copied best submissions.
    kind: Literal["speed", "focus", "paste", "away", "similar"]
    # A sprint's question (up to 60) or a battle's minute (the game server stops at 45;
    # the shared bound lets 60 through).
    round: int = Field(ge=1, le=60)
    ms: int | None = Field(ge=0)
    chars: int | None = Field(default=None, ge=1)

    # The game server has always sent speed with ms and focus without, so no stored or
    # queued result is refused by this check.
    @model_validator(mode="after")
    def _fields_fit_kind(self) -> Self:
        timed = self.kind in ("speed", "away")
        if (self.ms is not None) != timed or (self.chars is not None) != (
            self.kind == "paste"
        ):
            raise ValueError(f"a {self.kind} signal with the wrong fields")
        return self


# Q-P3-20: this many signals in a quick match flag the player for review, nothing more.
FLAG_AT = 3
# Q-P5-17: a battle flags on any outside paste, or on this many long aways; Q-P5-20,
# on any similar code.
BATTLE_AWAYS_FLAG_AT = 5


def flagged(mode: str, signals: list[FairPlaySignal]) -> bool:
    if mode != "battle":
        return len(signals) >= FLAG_AT
    aways = sum(s.kind == "away" for s in signals)
    return aways >= BATTLE_AWAYS_FLAG_AT or any(
        s.kind in ("paste", "similar") for s in signals
    )


class BestCode(_Strict):
    """P5-W35 (Q-P5-22): a battle player's best submission, as the game server held it
    (its maxCodeBytes)."""

    language: str = Field(min_length=1, max_length=20)
    code: str = Field(max_length=256 * 1024)


class PlayerResult(_Strict):
    played_as: str = Field(min_length=1)
    total: int = Field(ge=0)
    time_ms: int = Field(ge=0)
    abandoned: bool
    answers: list[MatchAnswer] = Field(max_length=60)
    # At most a speed and a focus signal per round. A result from a game server older
    # than P3-W18-S02 has none.
    signals: list[FairPlaySignal] = Field(
        default_factory=list[FairPlaySignal], max_length=120
    )
    best: BestCode | None = None  # P5-W35: a battle's, for its AI code review
    # Q-WD-17: the hint levels a battle player opened, in order, and what they cost
    # (already off `total`; at most 10 + 30 + 60); none from a game server older than
    # it. Only the cost is stored.
    hints: list[Annotated[int, Field(ge=1, le=3)]] = Field(
        default_factory=list[int], max_length=3
    )
    hint_cost: int = Field(default=0, ge=0, le=100)
    # ADR-0065: a battle player's tests passed and the battle's tests, which rate it by
    # accuracy; none for quick games, or from a game server older than it.
    tests_passed: int | None = Field(default=None, ge=0)
    tests_total: int | None = Field(default=None, ge=0)

    @model_validator(mode="after")
    def _each_hint_once(self) -> Self:
        if len(set(self.hints)) != len(self.hints):
            raise ValueError("a hint level opened twice")
        return self

    @model_validator(mode="after")
    def _tests_counted_whole(self) -> Self:
        if (self.tests_passed is None) != (self.tests_total is None):
            raise ValueError("tests passed and tests total come together")
        if (
            self.tests_passed is not None
            and self.tests_total is not None
            and self.tests_passed > self.tests_total
        ):
            raise ValueError("more tests passed than there are")
        return self


class MatchResult(_Strict):
    match_id: UUID
    finished_at: datetime
    outcome: Literal["finished", "abandoned", "cancelled", "void"]
    winner: str | None = Field(min_length=1)
    players: list[PlayerResult] = Field(min_length=1, max_length=8)


def parse_result(raw: bytes) -> MatchResult | None:
    """The result, or None (logged) when it isn't one: not retried, it won't change."""
    try:
        return MatchResult.model_validate_json(raw)
    except ValidationError as error:
        log.error("game: result refused", error=str(error))
        return None


class ResultsRedis(Protocol):
    """The calls the relay makes (redis-py)."""

    def blmove(
        self, first_list: str, second_list: str, timeout: int, src: str, dest: str
    ) -> bytes | None: ...
    def lrange(self, name: str, start: int, end: int) -> list[bytes]: ...
    def lrem(self, name: str, count: int, value: bytes) -> int: ...
    def lpush(self, name: str, *values: bytes) -> int: ...
    def get(self, name: str) -> bytes | None: ...


def _send(redis: ResultsRedis, queue: JobQueue, raw: bytes, prefix: str) -> None:
    working = f"{prefix}results:working"
    try:
        match_id = str(UUID(raw.decode()))
    except (ValueError, UnicodeDecodeError):
        log.error("game: result refused", reason="not a match id")
        redis.lpush(f"{prefix}results:refused", raw)
        redis.lrem(working, 1, raw)
        return
    queue.enqueue("match_finished", {"match_id": match_id}, f"match-{match_id}")
    redis.lrem(working, 1, raw)


def relay_list(
    redis: ResultsRedis,
    stop: threading.Event,
    source: str,
    send: Callable[[bytes], None],
    wait_seconds: int = 1,
) -> None:
    """Moves entries from the `source` list to `send` until stopped. Each is moved to
    a working list first and leaves it only once sent (`send` removes it), so a crash
    re-sends it on the next start; the queue's key and the stage's once-only write
    absorb a repeat."""
    working = f"{source}:working"
    resent = False
    while not stop.is_set():
        try:
            # Several workers each re-send the working list at start, including entries
            # another is still sending; the queue's key and the once-only write
            # absorb that.
            if not resent:
                for raw in redis.lrange(working, 0, -1):
                    send(raw)
                resent = True
            raw = redis.blmove(source, working, wait_seconds, "RIGHT", "LEFT")
            if raw is not None:
                send(raw)
        except OSError as error:  # ConnectionError, TimeoutError: the adapter's
            # Valkey away for a moment (a restart, a failover): the entries wait in
            # it; say so and try again, rather than stopping every stage.
            log.warn("game: relay waiting for valkey", source=source, error=str(error))
            stop.wait(5)


def relay(
    redis: ResultsRedis,
    queue: JobQueue,
    stop: threading.Event,
    prefix: str = "game:",
    wait_seconds: int = 1,
) -> None:
    """Moves match ids from game:results to the queue until stopped."""
    relay_list(
        redis,
        stop,
        f"{prefix}results",
        lambda raw: _send(redis, queue, raw, prefix),
        wait_seconds,
    )
