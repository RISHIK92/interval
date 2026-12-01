"""The screen-facts question builder and result reader (no model call: a stub Decision)."""
from __future__ import annotations

from types import SimpleNamespace

from interval_generate import screen
from interval_generate.stages import vision_audit

DIAGRAM = {"beat": "scaling", "kind": "diagram", "narration": "New servers launch behind the front door.",
           "steps": [{"step": 1, "said": "new servers launch", "lines": ['shape s1 labelled "server 1" (service)', 'count: 6 "server" shapes drawn (6 alive, 0 dead, 0 hot)', 'status label under grp ("autoscaling group"): "2 running"']},
                     {"step": 2, "said": "behind the front", "lines": ['count: 6 "server" shapes drawn (6 alive, 0 dead, 0 hot)', 'traffic dots flow along the arrows (illustrative rate, not a number)']}]}
MATH = {"beat": "the-math", "kind": "math", "narration": "50k over 5 is 10k.", "lines": ['math line: "50k req/s ÷ 10k"']}
PAYLOAD = {"numbers": {"users": 50000.0, "per": 8333.333333}, "facts": [DIAGRAM, MATH, {"beat": "pred", "kind": "predict", "narration": "x", "lines": ["question: q"]}]}


class Stub:
    def __init__(self, noul, fact):
        self.answers = {k: {} for k in noul} | {f"screen-fact:{b}": {} for b in ("scaling", "the-math")}
        self._noul, self._fact = noul, fact

    def noul(self, name): return self._noul[name]
    def choice(self, name): return self._fact[name.split(":")[1]], {}


def test_questions_per_beat_kind():
    q = screen.screen_questions(PAYLOAD)
    assert sorted(q) == ["screen-a:scaling", "screen-a:the-math", "screen-b:scaling", "screen-c:scaling", "screen-fact:scaling", "screen-fact:the-math"]
    assert q["screen-a:scaling"]["type"] == "noul" and "New servers launch" in q["screen-a:scaling"]["instructions"]
    assert "per-node rate equals the total divided by" in q["screen-a:scaling"]["instructions"]
    assert "no spec, format" in q["screen-b:scaling"]["instructions"]
    assert "members of a group" in q["screen-c:scaling"]["instructions"]


def test_fact_choices_are_distinct_informative_first_and_end_in_none():
    crit = screen.screen_questions(PAYLOAD)["screen-fact:scaling"]["criteria"]
    assert list(crit)[-1] == "none"
    vals = list(crit.values())[:-1]
    assert len(vals) == len(set(vals)) == 3  # the repeated count and the dots line are dropped/deduped
    assert vals[-1].startswith("shape s1")  # labels and counts rank before plain shapes


def test_state_has_facts_per_step_and_numbers_but_not_predict():
    st = screen.screen_state(PAYLOAD)
    assert set(st["on_screen_facts"]) == {"scaling", "the-math"}
    assert st["on_screen_facts"]["scaling"][0]["narrator_says"] == "new servers launch"
    assert st["worked_example_numbers"]["per"] == 8333.333


def test_below_threshold_becomes_a_repair_issue_naming_beat_fact_and_conflict():
    noul = {"screen-a:scaling": 0.9, "screen-b:scaling": 0.95, "screen-c:scaling": 0.2, "screen-a:the-math": 0.99}
    d = Stub(noul, {"scaling": "F2", "the-math": "none"})
    res = screen.screen_results(d, PAYLOAD)
    assert res["the-math"]["issues"] == []
    (iss,) = res["scaling"]["issues"]
    assert iss["path"] == "beats/scaling/visual" and iss["check"] == "c" and iss["kind"] == "contradiction" and iss["score"] == 0.2
    assert '"2 running"' in iss["message"] and "count drawn does not match" in iss["message"] and "New servers launch" in iss["message"]
    f = screen.finding_lines(res)
    assert f[0]["kind"] == "contradiction" and f[0]["beat"] == "scaling" and f[0]["severity"] == "blocker"


def test_exactly_at_threshold_passes_and_mislabel_kind():
    d = Stub({"screen-a:scaling": 0.6, "screen-b:scaling": 0.59, "screen-c:scaling": 0.6, "screen-a:the-math": 1.0}, {"scaling": "none", "the-math": "none"})
    (iss,) = screen.screen_results(d, PAYLOAD)["scaling"]["issues"]
    assert iss["check"] == "b" and iss["kind"] == "mislabel" and iss["fact"] is None


def test_qa_kinds_map_to_critic_kinds():
    qa = {"issues": [{"kind": k, "beat": "b", "t": 1.0, "message": "m"} for k in ("overlap", "arrow-clutter", "dead-invariant", "cut-off", "density")]}
    assert [f["kind"] for f in screen.qa_findings(qa)] == ["collision", "clutter", "contradiction", "unreadable", "clutter"]


def test_vision_audit_is_off_by_default_forced_by_flag_and_sampled_by_hash(monkeypatch):
    monkeypatch.setenv("INTERVAL_ENV_FILE", "/nonexistent")
    monkeypatch.delenv("VIDEO_CRITIC_SAMPLE", raising=False)
    assert vision_audit("api-gateway") is False
    assert vision_audit("api-gateway", True) is True
    monkeypatch.setenv("VIDEO_CRITIC_SAMPLE", "1")
    assert vision_audit("api-gateway") is True
    monkeypatch.setenv("VIDEO_CRITIC_SAMPLE", "0.5")
    picks = [vision_audit(c) for c in ("a", "b", "c", "d", "e", "f", "g", "h", "i", "j")]
    assert picks == [vision_audit(c) for c in ("a", "b", "c", "d", "e", "f", "g", "h", "i", "j")] and 0 < sum(picks) < 10
