"""golden-1 (2026-12-01): a draft failed on a citation it invented, and a concept with one
source was skipped because the sufficiency check said "enough" so search never ran."""

from interval_generate.sources import needs_search
from interval_generate.stages import set_citations

GIVEN = [
    {"title": "Wikipedia: Tracing", "url": "https://en.wikipedia.org/wiki/Tracing_(software)", "passages": ["p"]},
    {"title": "OpenTelemetry docs", "url": "https://opentelemetry.io/docs/concepts/signals/traces/", "passages": ["p"]},
]


def test_citations_are_exactly_the_given_sources() -> None:
    spec = {"sources": [{"title": "Google Cloud Trace", "url": "https://cloud.google.com/trace/docs/trace-context/"}]}
    out, dropped = set_citations(spec, GIVEN)
    assert [s["url"] for s in out["sources"]] == [g["url"] for g in GIVEN]
    assert all(set(s) == {"title", "url"} for s in out["sources"])
    assert dropped == ["https://cloud.google.com/trace/docs/trace-context/"]


def test_citations_unchanged_when_already_right() -> None:
    spec = {"sources": [{"title": g["title"], "url": g["url"]} for g in GIVEN]}
    _out, dropped = set_citations(spec, GIVEN)
    assert dropped == []


def test_no_source_triggers_search_even_when_judged_enough() -> None:
    # Owner, 2026-12-01: one relevant source is enough to generate from; none is not.
    assert needs_search(enough=0.9, kept_sources=0)
    assert needs_search(enough=0.4, kept_sources=3)
    assert not needs_search(enough=0.9, kept_sources=1)


def test_citations_never_exceed_the_schema_limit() -> None:
    # golden-1: claim searches pushed http-caching-headers past 8 sources and resolve.ts crashed.
    many = [{"title": f"s{i}", "url": f"https://example.org/{i}", "passages": ["p"]} for i in range(11)]
    out, _ = set_citations({"sources": []}, many)
    assert len(out["sources"]) == 8
    assert out["sources"][0]["url"] == "https://example.org/0"  # reference layers come first
