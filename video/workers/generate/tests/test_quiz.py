"""The quiz stage: each code check with a good and a bad example, and the round logic with the
models mocked (keeps good questions, regenerates bad ones, respects its budget)."""

import json
from pathlib import Path
from typing import Any

import pytest

from interval_generate import eval as scorecard
from interval_generate import quiz as qr
from interval_generate import stages

BEATS = {"hook", "open", "trip", "probe", "recover"}
NARRATION = "A circuit breaker stops calls to a failing service after repeated errors, so the caller fails fast instead of waiting."
TEXTS = [NARRATION, "Retries on a struggling dependency make an outage worse."]


def q(**o: Any) -> qr.Q:
    d: dict[str, Any] = dict(stem="Why does a breaker fail calls fast while open?", options=["It spares a sick service", "It saves caller memory", "It speeds up retries", "It clears the cache"], correct=0, explain="Fast failure gives the service room to recover.", beat="open", citation="stops calls to a failing service after repeated errors")
    d.update(o)
    return qr.Q(**d)


def checked(**o: Any) -> qr.Q:
    return qr.check_question(q(**o), beats=BEATS, texts=TEXTS)


def test_a_good_question_passes_every_code_check() -> None:
    x = checked()
    assert x.ok() and x.messages == []


@pytest.mark.parametrize("bad,check", [
    ({"options": ["a", "a", "b", "c"]}, "shape"),
    ({"options": ["a", "b", "c"]}, "shape"),
    ({"options": ["a", "b", "", "c"]}, "shape"),
    ({"correct": 4}, "shape"),
    ({"stem": "Why does a breaker open, as the video shows after the third failure?"}, "stand_alone"),
    ({"options": ["The narrator says it spares load", "It saves memory", "It speeds retries", "It clears cache"]}, "stand_alone"),
    ({"citation": "breakers are made of copper wire"}, "citation"),
    ({"citation": "a circuit"}, "citation"),
    ({"options": ["It spares a sick service", "It saves caller memory", "All of the above", "None of the above"]}, "banned_options"),
    ({"options": ["It spares a sick service", "It saves caller memory", "Both A and B", "It clears the cache"]}, "banned_options"),
    ({"options": ["It spares a sick service and the callers it protects", "Saves memory", "Speeds retries", "Clears cache"]}, "length_giveaway"),
    ({"beat": "nope"}, "beat"),
])
def test_each_code_check_fails_its_bad_example(bad: dict, check: str) -> None:
    x = checked(**bad)
    assert x.checks[check] is False and not x.ok()
    assert x.messages


def test_stand_alone_accepts_domain_words_that_are_not_the_source() -> None:
    assert not qr.refers_to_source("A thread writes to the critical section while another waits")
    assert not qr.refers_to_source("Why does a circuit breaker open after errors?")
    assert qr.refers_to_source("According to the article, why does it open?")
    assert qr.refers_to_source("What does the narrator recommend?")


def test_citation_is_found_by_words_in_sources_or_narration() -> None:
    assert qr.citation_found("Retries on a STRUGGLING dependency make an outage worse", TEXTS)  # case and punctuation differ
    assert qr.citation_found("so the caller fails fast, instead of waiting", TEXTS)
    assert not qr.citation_found("retries on a dependency make worse", TEXTS)  # words skipped


def test_length_giveaway_allows_up_to_40_percent_and_names_the_numbers() -> None:
    ok = checked(options=["Fail fast now", "Cache more data", "Retry harder soon", "Grow the pool"], correct=0)
    assert ok.checks["length_giveaway"] is True
    edge = checked(options=["x" * 14, "y" * 10, "z" * 10, "w" * 10], correct=0)  # exactly 1.4x
    assert edge.checks["length_giveaway"] is True
    over = checked(options=["x" * 15, "y" * 10, "z" * 10, "w" * 10], correct=0)
    assert over.checks["length_giveaway"] is False and "15 chars" in " ".join(over.messages)
    longer_wrong = checked(options=["x" * 10, "y" * 30, "z" * 10, "w" * 10], correct=0)  # a long wrong option is no giveaway
    assert longer_wrong.checks["length_giveaway"] is True


def test_short_stems_and_options_with_prescriptive_messages() -> None:
    assert checked(stem="x" * 110).checks["size"] is True
    long_stem = checked(stem="Why does " + "a circuit breaker " * 8 + "fail fast?")
    assert long_stem.checks["size"] is False
    assert f"stem is {len(long_stem.stem)} chars; max 110: cut the setup, keep the question" in long_stem.messages
    long_opt = checked(options=["x" * 50, "b" * 40, "c" * 40, "d" * 40])
    assert long_opt.checks["size"] is True
    long_opt = checked(options=["It spares a sick service by refusing every call it gets", "b", "c", "d"])
    assert long_opt.checks["size"] is False and any(m.startswith("option 0 is 55 chars; max 50") for m in long_opt.messages)


def test_questions_must_cite_different_beats_and_not_repeat_stems() -> None:
    kept = [checked(beat="open")]
    same_beat = checked(beat="open", stem="How does an open breaker treat calls that arrive later?")
    other = checked(beat="trip", stem="After how many errors should a breaker trip in busy systems?")
    dup = checked(beat="probe", stem="Why does a breaker fail calls fast while open")
    qr.check_set(kept, [same_beat, other, dup], n_beats=5)
    assert same_beat.checks["beat"] is False and "different beat" in same_beat.messages[-1]
    assert other.ok()
    assert dup.checks["stem_unique"] is False


def test_a_video_with_fewer_than_four_beats_may_reuse_a_beat_only_as_needed() -> None:
    a, b, c, d = (checked(beat=bt, stem=f"Question number {i} about something quite different {bt}?") for i, bt in enumerate(["open", "open", "trip", "trip"]))
    qr.check_set([], [a, b, c, d], n_beats=2)
    assert all(x.checks["beat"] is True for x in (a, b, c, d))  # 2 beats, 4 questions: twice each
    e = checked(beat="open", stem="Yet another distinct question about circuits and their use?")
    qr.check_set([a, b], [e], n_beats=2)
    assert e.checks["beat"] is False


def test_the_four_keys_must_not_all_sit_in_one_position() -> None:
    same = [checked(correct=1) for _ in range(4)]
    qr.check_positions(same)
    assert same[-1].checks["position"] is False and all(x.checks["position"] for x in same[:3])
    varied = [checked(correct=i) for i in range(4)]
    qr.check_positions(varied)
    assert all(x.checks["position"] for x in varied)


def test_shuffle_moves_the_key_with_its_option() -> None:
    import random
    x = qr.shuffled(q(), random.Random("s"))
    assert x.options[x.correct] == "It spares a sick service"


# ---- the rounds ------------------------------------------------------------------------------
def make(i: int, **o: Any) -> qr.Q:
    d: dict[str, Any] = dict(stem=["Why do breakers refuse calls while open?", "What does a half-open probe decide?", "When should a breaker trip on errors?", "How can retries worsen an outage?", "Which signal closes a tripped breaker?", "Where does a fallback response belong?", "Who needs protection from slow dependencies?", "Can timeouts replace a breaker entirely?"][i], beat=["hook", "open", "trip", "probe", "recover"][i % 5], correct=i % 4,
                             options=[f"Option {k} of {i}" for k in range(4)], citation="stops calls to a failing service after repeated errors")
    d.update(o)
    return q(**d)


class Env:
    def __init__(self, tmp: Path, mp: pytest.MonkeyPatch, writes: list[list[qr.Q]], bad_blind: set[str] | None = None) -> None:
        self.writes, self.asked, self.judged = list(writes), [], []
        self.bad_blind = bad_blind or set()
        spec = {"concept": "cb", "title": "Circuit breakers", "vars": {}, "derived": {}, "slots": [], "scenarios": [], "beats": []}
        self.w = stages.Work("cb", "Circuit breakers", root=tmp)
        self.w.spec_path.write_text(json.dumps(spec))
        mp.setattr(stages, "_node", lambda script, *a, **k: {"beats": [{"id": b, "narration": NARRATION} for b in sorted(BEATS)]} if script == "resolve.ts" else {"issues": []})
        mp.setattr(stages, "_quiz_write", self.write)
        mp.setattr(stages, "_quiz_judge", self.judge)

    def write(self, w: Any, spec: Any, beats: Any, sources: Any, n: int, kept: list, feedback: list[str], rnd: int) -> tuple[list, float]:
        self.asked.append({"n": n, "kept": [k.stem for k in kept], "feedback": list(feedback)})
        return self.writes.pop(0)[:n], 0.0

    def judge(self, w: Any, spec: Any, qs: list) -> float:
        for x in qs:
            self.judged.append(x.stem)
            bad = x.stem in self.bad_blind
            x.blind = {"p_key": 0.2 if bad else 0.9, "picked": "B", "probabilities": {}}
            x.checks["blind"], x.checks["concept"] = not bad, True
            if bad:
                x.messages.append("blind answer disagrees")
        return 0.001


def run(tmp_path: Path, mp: pytest.MonkeyPatch, writes: list[list[qr.Q]], bad_blind: set[str] | None = None, rounds: int = 3) -> tuple[dict, Env]:
    env = Env(tmp_path, mp, writes, bad_blind)
    return stages.quiz(env.w, [{"title": "t", "url": "u", "passages": ["Retries on a struggling dependency make an outage worse."]}], rounds), env


def test_four_good_questions_pass_in_one_round_and_land_in_the_spec(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    out, env = run(tmp_path, monkeypatch, [[make(i) for i in range(4)]])
    assert out["status"] == "ok" and out["valid"] == 4 and out["rounds"] == 1
    assert len(json.loads(env.w.spec_path.read_text())["quiz"]) == 4
    assert json.loads((tmp_path / "run.json").read_text())["quiz"]["status"] == "ok"


def test_bad_questions_are_regenerated_and_good_ones_kept(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    first = [make(0), make(1, stem="Why? As the video shows, what is described above?"), make(2), make(3)]
    second = [make(4, beat="recover", stem="Which signal closes a tripped breaker?")]
    out, env = run(tmp_path, monkeypatch, [first, second])
    assert out["status"] == "ok" and out["rounds"] == 2
    assert env.asked[1]["n"] == 1 and len(env.asked[1]["kept"]) == 3  # only the failed one is rewritten
    assert any("refers to its source" in f for f in env.asked[1]["feedback"])
    assert [x["stem"] for x in out["questions"]][:3] == [first[0].stem, first[2].stem, first[3].stem]


def test_a_blind_answer_that_disagrees_sends_the_question_back(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    first = [make(i) for i in range(4)]
    out, env = run(tmp_path, monkeypatch, [first, [make(4, beat="recover", stem="Which signal closes a tripped breaker?")]], bad_blind={first[3].stem})
    assert out["status"] == "ok" and out["rounds"] == 2
    assert env.judged.count(first[0].stem) == 1  # kept questions are not judged again
    assert out["rounds_log"][0]["failed"][0]["blind"]["p_key"] == 0.2


def test_the_round_budget_is_respected_and_valid_ones_are_kept_for_review(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    bad = lambda i: make(i, stem=f"{['Alpha', 'Bravo', 'Charlie', 'Delta'][i]} widgets differ how? See the article.")
    writes = [[make(0), make(1), bad(2), bad(3)], [bad(2)], [bad(3)], [bad(2)], [bad(3)]]
    out, env = run(tmp_path, monkeypatch, writes, rounds=3)
    assert len(env.asked) == 4  # the first draft and 3 regeneration rounds, no more
    assert out["status"] == "needs_review" and out["valid"] == 2
    assert "quiz" not in json.loads(env.w.spec_path.read_text())  # the schema wants exactly 4
    assert any("2 of 4 valid" in r for r in out["reasons"])
    assert len(json.loads((tmp_path / "run.json").read_text())["quiz"]["questions"]) == 2


def test_a_writer_failure_never_raises(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    env = Env(tmp_path, monkeypatch, [])
    monkeypatch.setattr(stages, "_quiz_write", lambda *a, **k: (_ for _ in ()).throw(stages.ModelError("down")))
    out = stages.quiz(env.w, [], 3)
    assert out["status"] == "needs_review" and out["valid"] == 0 and "writer failed" in out["reasons"][0]


def test_manifest_and_scorecard_count_an_incomplete_quiz_as_its_own_reason() -> None:
    row = lambda c, st, why: {"concept": c, "status": st, "reasons": why, "quiz": {"status": "ok" if not why else "needs_review", "valid": 4 if not why else 2}}
    t = scorecard.totals([
        {**row("a", "ready", []), "cost_usd": 0.0},
        {**row("b", "needs_review", ["quiz: 2 of 4 valid questions after 4 round(s)"]), "cost_usd": 0.0},
    ])
    assert t["quiz_incomplete"]["concepts"] == ["b"]
    assert t["quiz_incomplete"]["reasons"] == [("quiz: N of N valid questions after N round(s)", 1)]
