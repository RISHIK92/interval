"""Decision-model adapter: OpenRouter's Decisions API (e.g. TypeSafe's Jev). Only
ai/gateway.py calls it. A decision model answers typed questions (choice, score,
yes/no) about a state with probabilities, not text; OpenRouter reports each call's
cost (OPS-4). The price cap applies as to any model."""

import time
from collections.abc import Callable
from decimal import Decimal
from typing import Annotated, Literal

import httpx
from pydantic import BaseModel, Field, ValidationError

from interval_db.generated import AiProvider
from interval_jobs import log
from interval_jobs.adapters.openrouter import (
    ListedOutputPrices,
    Pricing,
    endpoint_pricings,
)
from interval_jobs.adapters.price_cap import MAX_OUTPUT_USD_PER_MILLION, refuse_over_cap
from interval_jobs.adapters.rate_limited import post_until_allowed
from interval_jobs.ports import (
    ChoiceAnswer,
    Decision,
    DecisionAnswer,
    DecisionState,
    ModelError,
    NoulAnswer,
    ScoreAnswer,
)

URL = "https://openrouter.ai/api/alpha/decisions"
TIMEOUT_S = 120.0
PICK_TTL_S = 3600.0
PRICE_TIMEOUT_S = 10.0  # the hourly re-read runs inline in the consume loop


class _Choice(BaseModel):
    type: Literal["choice"]
    choice: str
    probabilities: dict[str, float] = {}


class _Score(BaseModel):
    type: Literal["score"]
    score: float


class _Noul(BaseModel):
    type: Literal["noul"]
    noul: float


class _Usage(BaseModel):
    input_tokens: int
    output_tokens: int
    cost: Decimal  # required: a call without one can't be budgeted (OPS-4)


class _Response(BaseModel):
    answers: dict[str, Annotated[_Choice | _Score | _Noul, Field(discriminator="type")]]
    usage: _Usage


def _answer(raw: _Choice | _Score | _Noul) -> DecisionAnswer:
    if isinstance(raw, _Choice):
        return ChoiceAnswer(raw.choice, raw.probabilities)
    if isinstance(raw, _Score):
        return ScoreAnswer(raw.score)
    return NoulAnswer(raw.noul)


class OpenRouterDecisions:
    provider: AiProvider = "openrouter"

    def __init__(
        self,
        http: httpx.Client,
        api_key: str,
        sleep: Callable[[float], None] = time.sleep,
        output_price: Callable[[str], Decimal | None] | None = None,
    ) -> None:
        self._http = http
        self._api_key = api_key
        self._sleep = sleep
        self._output_price = output_price or ListedOutputPrices(http)

    def decide(
        self, model: str, state: DecisionState, questions: dict[str, object]
    ) -> Decision:
        refuse_over_cap("openrouter", model, self._output_price(model))
        try:
            response = post_until_allowed(
                self._http,
                URL,
                json={"model": model, "state": state, "questions": questions},
                headers={"authorization": f"Bearer {self._api_key}"},
                timeout=TIMEOUT_S,
                sleep=self._sleep,
            )
            response.raise_for_status()
            body = _Response.model_validate_json(response.content)
        except (httpx.HTTPError, ValidationError) as error:
            raise ModelError(f"openrouter decisions {model}: {error}") from error
        return Decision(
            answers={name: _answer(raw) for name, raw in body.answers.items()},
            input_tokens=body.usage.input_tokens,
            output_tokens=body.usage.output_tokens,
            cost_usd=body.usage.cost,
        )


def _allowed(pricings: list[Pricing]) -> bool:
    return bool(pricings) and all(
        p.prompt is not None
        and p.prompt >= 0
        and 0 <= p.completion * 1_000_000 <= MAX_OUTPUT_USD_PER_MILLION
        for p in pricings
    )


class CheapestListed:
    """A decision-model setting may list fallbacks, "decisions:a,b" (owner, 2026-12-07:
    Perplexity's Decider V1.3 free, else V1.2 when V1.3 is gone or dearer). Hourly, the
    one OpenRouter lists at the lowest price per input plus output token (at its
    dearest provider) is picked, the first on a tie. One the price cap would refuse
    (dearer output, or a variable price) is passed over, and so is one whose listing
    can't be read just then, for that hour. With none left the first is asked, so the
    failure shows. Picked here, not per call, so stored answers and tags
    name the model that gave them."""

    def __init__(
        self,
        http: httpx.Client,
        models: list[str],
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        if len(models) < 2:
            raise ValueError("a fallback list needs two models or more")
        if not all(models):
            raise ValueError("a fallback list has an empty model")
        self._http = http
        self._models = models
        self._clock = clock
        self._picked: tuple[float, str] | None = None

    def __call__(self) -> str:
        now = self._clock()
        if self._picked is not None and now - self._picked[0] < PICK_TTL_S:
            return self._picked[1]
        priced: list[tuple[Decimal, int, str]] = []
        for order, model in enumerate(self._models):
            pricings = endpoint_pricings(self._http, model, PRICE_TIMEOUT_S)
            if _allowed(pricings):
                total = max((p.prompt or Decimal(0)) + p.completion for p in pricings)
                priced.append((total, order, model))
        model = min(priced)[2] if priced else self._models[0]
        if self._picked is None or self._picked[1] != model:
            # A fallback answering means the first is gone or dearer: worth a look.
            report = log.info if model == self._models[0] else log.warn
            report("ai: decision model picked", model=model, listed=len(priced))
        self._picked = (now, model)
        return model
