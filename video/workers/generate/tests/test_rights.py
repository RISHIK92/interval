"""Owner, 2026-12-01: narration close to source wording is fine; only long verbatim copying
(ING-2) blocks. golden-1 had 13 beats flagged by the model's opinion of closeness."""

from interval_generate.stages import verbatim_runs

SRC = [{"title": "t", "url": "u", "passages": [
    "Tail latency is the small percentage of response times from a system that take the longest in comparison to the bulk of its response times."
]}]


def test_shared_terminology_is_not_copying() -> None:
    assert verbatim_runs("Tail latency describes the slowest response times, the long tail of the distribution.", SRC) == []


def test_a_long_exact_run_is_copying() -> None:
    n = "Remember: the small percentage of response times from a system that take the longest in comparison to the rest."
    runs = verbatim_runs(n, SRC)
    assert len(runs) == 1 and runs[0].startswith("the small percentage of response times")


def test_case_and_punctuation_do_not_hide_copying() -> None:
    n = "THE SMALL PERCENTAGE, of response times from a system that take the longest in comparison!"
    assert verbatim_runs(n, SRC) != []
