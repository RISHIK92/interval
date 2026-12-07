"""A decision-model setting may list fallbacks (owner, 2026-12-07: Perplexity's Decider
V1.3 free, else V1.2 when V1.3 is gone or dearer). The cheapest model OpenRouter lists
answers, the first on a tie; the pick is read again hourly."""

from collections.abc import Mapping

import httpx
import pytest

from interval_jobs.adapters.openrouter_decisions import CheapestListed

A, B = "p/new:free", "p/old"


def picker(
    prices: Mapping[str, Mapping[str, str] | None],
    now: list[float] | None = None,
    reads: list[str] | None = None,
) -> CheapestListed:
    def handler(request: httpx.Request) -> httpx.Response:
        model = request.url.path.removeprefix("/api/v1/models/").removesuffix(
            "/endpoints"
        )
        if reads is not None:
            reads.append(model)
        pricing = prices[model]
        if pricing is None:
            return httpx.Response(404, json={"error": {"message": "not found"}})
        return httpx.Response(200, json={"data": {"endpoints": [{"pricing": pricing}]}})

    clock = now if now is not None else [0.0]
    return CheapestListed(
        httpx.Client(transport=httpx.MockTransport(handler)),
        [A, B],
        clock=lambda: clock[0],
    )


FREE = {"prompt": "0", "completion": "0"}
CHEAP = {"prompt": "0.00000002", "completion": "0"}
DEAR = {"prompt": "0.0000001", "completion": "0"}


def test_the_first_answers_while_it_is_no_dearer() -> None:
    assert picker({A: FREE, B: CHEAP})() == A
    assert picker({A: FREE, B: FREE})() == A  # a tie keeps the order set


def test_a_fallback_answers_when_the_first_turns_dearer_or_leaves_the_list() -> None:
    assert picker({A: DEAR, B: CHEAP})() == B
    assert picker({A: None, B: CHEAP})() == B


def test_input_and_output_prices_both_count() -> None:
    dear_output = {"prompt": "0", "completion": "0.0000001"}
    assert picker({A: dear_output, B: CHEAP})() == B


def test_with_none_listed_the_first_is_asked_so_the_failure_shows() -> None:
    assert picker({A: None, B: None})() == A


def test_the_pick_is_read_again_after_an_hour() -> None:
    prices: dict[str, Mapping[str, str] | None] = {A: FREE, B: CHEAP}
    now, reads = [0.0], list[str]()
    pick = picker(prices, now, reads)
    assert pick() == A
    prices[A] = DEAR
    now[0] = 3599.0
    assert pick() == A
    now[0] = 3601.0
    assert pick() == B
    assert reads == [A, B, A, B]


def test_an_empty_or_single_list_is_refused() -> None:
    http = httpx.Client()
    with pytest.raises(ValueError, match="fallback"):
        CheapestListed(http, [A])
    with pytest.raises(ValueError, match="empty"):
        CheapestListed(http, [A, ""])


def test_one_the_price_cap_would_refuse_is_passed_over() -> None:
    dear_output = {"prompt": "0", "completion": "0.000001"}  # $1 per million
    variable = {"prompt": "-1", "completion": "-1"}
    assert picker({A: dear_output, B: DEAR})() == B
    assert picker({A: variable, B: DEAR})() == B
