"""Source resolver, one per concept: where a video's grounding passages come from.

Layers: (1) reference (Wikipedia, CC BY-SA 4.0) and (2) a per-topic allowlist of official docs, both free
and disk-cached; relevance gate (Decisions call, one noul question per passage); (3) a sufficiency
decision (SUFFICIENCY_MODEL, pplx-decider); (4) only when it says "not enough", a Perplexity Sonar web search
(SEARCH_MODEL), whose passages pass the same gate. Interval's own tagged articles are NOT grounding any
more; they become `further_reading` links (title + url) elsewhere (worker.py).

Politeness: User-Agent "IntervalExplainerBot/0.1" (no contact details), robots.txt honoured for
allowlist fetches (Wikipedia is read through its official API), 30-day cache at state/source_cache.
Every model call goes through the gateway ledger under stage names `sources-*`. API keys never printed.
"""
from __future__ import annotations

import hashlib
import json
import re
import time
from html.parser import HTMLParser
from pathlib import Path
from urllib import robotparser
from urllib.parse import quote, urlsplit

import httpx
import yaml

from .gateway import REPO, Ledger, ModelError, complete, decide, model_for, parse_json

UA = "IntervalExplainerBot/0.1"
CACHE_DIR = Path(__file__).resolve().parents[1] / "state" / "source_cache"
TTL_S = 30 * 86400
GATE_MIN, ENOUGH_MIN = 0.6, 0.7
MAX_PARA_CHARS, WIKI_MAX, PAGE_MAX, GATE_MAX, MIN_KEPT_SOURCES = 1500, 6, 6, 24, 2
WIKI_LICENSE = "CC BY-SA 4.0"
SEARCH_LICENSE = "unknown (web page found by search; grounding only, narration is our own words)"
STOP = set("a an the of and or to in on for is are vs versus with how what why".split())


# ---- polite, cached fetching ------------------------------------------------------------
def _cache_path(url: str) -> Path:
    return CACHE_DIR / (hashlib.sha256(url.encode()).hexdigest()[:32] + ".json")


def fetch(url: str, *, robots: bool = False) -> str | None:
    """GET `url` as text (None if blocked/failed). Cached by URL for 30 days, failures too."""
    p = _cache_path(url)
    try:
        c = json.loads(p.read_text())
        if time.time() - c["t"] < TTL_S:
            return c["text"]
    except (OSError, ValueError, KeyError):
        pass
    text: str | None = None
    if not robots or _robots_ok(url):
        try:
            r = httpx.get(url, headers={"User-Agent": UA, "Accept": "text/html,application/json"}, timeout=30, follow_redirects=True)
            text = r.text if r.status_code == 200 else None
        except httpx.HTTPError:
            text = None
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps({"url": url, "t": time.time(), "text": text}))
    return text


def _robots_ok(url: str) -> bool:
    u = urlsplit(url)
    txt = fetch(f"{u.scheme}://{u.netloc}/robots.txt")  # cached like everything else; not itself robots-checked
    if txt is None:
        return True  # no robots.txt (or unreachable): allowed by convention
    rp = robotparser.RobotFileParser()
    rp.parse(txt.splitlines())
    return rp.can_fetch(UA, url)


class _Text(HTMLParser):
    SKIP = {"script", "style", "nav", "header", "footer", "aside", "noscript", "svg", "form", "button"}
    BLOCK = {"p", "li", "h1", "h2", "h3", "h4", "pre", "tr", "dd", "dt", "div", "section", "br"}

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.skip, self.out, self.cur = 0, [], []

    def _flush(self) -> None:
        t = re.sub(r"\s+", " ", "".join(self.cur)).strip()
        if t:
            self.out.append(t)
        self.cur = []

    def handle_starttag(self, tag, attrs):
        if tag in self.SKIP:
            self.skip += 1
        elif tag in self.BLOCK:
            self._flush()

    def handle_endtag(self, tag):
        if tag in self.SKIP:
            self.skip = max(0, self.skip - 1)
        elif tag in self.BLOCK:
            self._flush()

    def handle_data(self, data):
        if not self.skip:
            self.cur.append(data)


def html_paragraphs(html: str) -> list[str]:
    t = _Text()
    t.feed(html)
    t._flush()
    return [p for p in t.out if len(p) >= 80 and len(p.split()) >= 12]


def _tokens(s: str) -> set[str]:
    return {w for w in re.findall(r"[a-z0-9]+", s.lower()) if w not in STOP and len(w) > 2}


# ---- layer 1: reference -----------------------------------------------------------------
def wikipedia(name: str) -> dict | None:
    q = quote(name)
    raw = fetch(f"https://en.wikipedia.org/w/rest.php/v1/search/page?q={q}&limit=3")
    try:
        pages = json.loads(raw or "{}").get("pages") or []
    except ValueError:
        pages = []
    if not pages:
        return None
    title = pages[0]["title"]
    raw = fetch(f"https://en.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&format=json&redirects=1&titles={quote(title)}")
    try:
        page = next(iter(json.loads(raw or "{}")["query"]["pages"].values()))
        text = page.get("extract") or ""
    except (ValueError, KeyError, StopIteration):
        return None
    paras = [re.sub(r"\s+", " ", p).strip() for p in re.split(r"\n\s*\n|\n(?==)", text)]
    paras = [p[:MAX_PARA_CHARS] for p in paras if len(p) >= 80 and not p.startswith("==")]
    if not paras:
        return None
    url = "https://en.wikipedia.org/wiki/" + quote(title.replace(" ", "_"))
    return {"title": f"Wikipedia: {title}", "url": url, "layer": "reference", "license": WIKI_LICENSE, "passages": paras[:10]}


# ---- layer 2: allowlist -----------------------------------------------------------------
def allowlist(slug: str, name: str, description: str) -> list[dict]:
    cfg = yaml.safe_load((Path(__file__).parent / "sources_allowlist.yaml").read_text())
    want = _tokens(f"{slug.replace('-', ' ')} {name} {description}")
    out = []
    for pg in cfg["pages"]:
        if not any(m in slug for m in pg["match"]):
            continue
        html = fetch(pg["url"], robots=True)
        if not html:
            continue
        paras = html_paragraphs(html)
        scored = sorted(range(len(paras)), key=lambda i: -len(want & _tokens(paras[i])))
        keep = sorted(i for i in scored[:PAGE_MAX * 2] if want & _tokens(paras[i]))[:PAGE_MAX * 2]
        if keep:
            out.append({"title": pg["title"], "url": pg["url"], "layer": "allowlist", "license": cfg["licenses"][pg["key"]], "passages": [paras[i][:MAX_PARA_CHARS] for i in keep]})
    return out


# ---- relevance gate -----------------------------------------------------------------------
def _noul(instr: str) -> dict:
    return {"type": "noul", "instructions": instr, "criteria": {"true": "yes", "false": "no"}}


def gate(ledger: Ledger, concept: dict, cands: list[dict], stage: str) -> tuple[list[dict], dict]:
    """Keep passages the decision model scores >= GATE_MIN on 'explains, not just mentions'."""
    flat = [(si, pi) for si, s in enumerate(cands) for pi in range(len(s["passages"]))][:GATE_MAX]
    info = {"candidates": len(flat), "kept": 0, "dropped": 0, "cost_usd": 0.0, "scores": []}
    if not flat:
        return [], info
    state = {"concept": concept["name"], "description": concept.get("description") or "",
             "passages": "\n\n".join(f"[p{n}] {cands[si]['passages'][pi]}" for n, (si, pi) in enumerate(flat))}
    qs = {f"p{n}": _noul(f"Does passage [p{n}] explain {concept['name']} (defines it, shows how it works or why it matters), not just mention it?") for n in range(len(flat))}
    d = decide(ledger=ledger, stage=stage, state=state, questions=qs)
    info["cost_usd"] = d.cost_usd
    keep: dict[int, list[str]] = {}
    for n, (si, pi) in enumerate(flat):
        sc = d.noul(f"p{n}")
        info["scores"].append(round(sc, 2))
        if sc >= GATE_MIN:
            keep.setdefault(si, []).append(cands[si]["passages"][pi])
    out = [{**{k: v for k, v in cands[si].items() if k != "passages"}, "passages": ps[:WIKI_MAX if cands[si]["layer"] == "reference" else PAGE_MAX]} for si, ps in sorted(keep.items())]
    info["kept"] = sum(len(s["passages"]) for s in out)
    info["dropped"] = len(flat) - info["kept"]
    return out, info


# ---- sufficiency: is it enough? ---------------------------------------------------------------------
def sufficiency(ledger: Ledger, concept: dict, kept: list[dict]) -> dict:
    body = "\n\n".join(f"[{i}] {s['title']}\n" + "\n".join(f"- {p[:700]}" for p in s["passages"]) for i, s in enumerate(kept, 1))[:7000]
    state = {"concept": concept["name"], "description": concept.get("description") or "", "passages": body or "(no passages)"}
    qs = {
        "enough": _noul(f"Are these passages enough to explain {concept['name']} accurately in a 60-second video, covering what it is, how it works and one trade-off?"),
        "missing": {"type": "choice", "instructions": f"What is most lacking in these passages for explaining {concept['name']} in a 60-second video?",
                    "criteria": {"definition": "A clear definition of what it is", "mechanism": "How it works", "tradeoff": "A trade-off or when it goes wrong", "numbers": "Concrete figures or magnitudes", "none": "Nothing important is missing"}},
    }
    want = model_for("SUFFICIENCY_MODEL")
    rec = {"requested_model": want, "model": want, "fallback": None}
    try:
        d = decide(ledger=ledger, stage="sources-sufficiency", state=state, questions=qs, model=want)
    except ModelError as e:
        fb = model_for("DECISION_MODEL")
        rec["fallback"] = f"{want} rejected ({str(e)[:160]}); used {fb}"
        d = decide(ledger=ledger, stage="sources-sufficiency (fallback)", state=state, questions=qs, model=fb)
    rec["model"] = d.model
    rec["enough"] = round(d.noul("enough"), 3)
    rec["missing"], _ = d.choice("missing")
    rec["cost_usd"] = d.cost_usd
    return rec


# ---- layer 3: web search ----------------------------------------------------------------------
def web_search(ledger: Ledger, concept: dict, missing: str) -> tuple[list[dict], dict]:
    focus = {"definition": "a precise definition", "mechanism": "how it works step by step", "tradeoff": "its main trade-off or failure mode", "numbers": "typical concrete numbers and magnitudes", "none": "a clear explanation"}.get(missing, "a clear explanation")
    prompt = (f"Find authoritative web sources (official docs, standards, well-known engineering references) that explain the software-engineering concept "
              f"\"{concept['name']}\" ({concept.get('description') or ''}). Focus on {focus}. Return JSON only: "
              '{"passages":[{"url":"<source page URL>","title":"<page title>","text":"<2-5 sentences paraphrasing or closely quoting what that page says>"}]} with at most 4 passages, each from a different page.')
    info = {"model": model_for("SEARCH_MODEL"), "missing": missing, "cost_usd": 0.0, "citations": []}
    try:
        c = complete(ledger=ledger, stage="sources-search", model=info["model"], messages=[{"role": "user", "content": prompt}], max_tokens=3000, temperature=0)
        info["cost_usd"], info["citations"] = c.cost_usd, list(c.citations)
        items = parse_json(c.text).get("passages") or []
    except (ModelError, ValueError) as e:
        info["error"] = f"{type(e).__name__}: {str(e)[:200]}"
        return [], info
    by: dict[str, dict] = {}
    for it in items[:4]:
        url, text = str(it.get("url") or ""), re.sub(r"\s+", " ", str(it.get("text") or "")).strip()
        if not url.startswith("http") or len(text) < 60:
            continue
        s = by.setdefault(url, {"title": str(it.get("title") or urlsplit(url).netloc)[:160], "url": url, "layer": "search", "license": SEARCH_LICENSE, "passages": []})
        s["passages"].append(text[:MAX_PARA_CHARS])
    info["urls_cited_not_returned"] = [u for u in info["citations"] if u not in by][:8]
    return list(by.values()), info


def claim_search(ledger: Ledger, concept: str, claim: str) -> tuple[list[dict], dict]:
    """One weak narration claim: look for an authoritative page that states it (owner,
    2026-11-30: strict grounding, plus a search per weak claim). Returns sources in the
    usual shape; an empty list when nothing supports it."""
    prompt = (f"In the context of the software-engineering concept \"{concept}\", find an authoritative web source (official docs, standards, "
              f"well-known engineering references) that explicitly states or directly supports this claim:\n\"{claim}\"\n"
              'Return JSON only: {"supported": true|false, "url": "<page URL>", "title": "<page title>", "text": "<2-4 sentences: what that page says that bears on the claim>"}. '
              "Set supported=false if no reliable page states it, or if pages contradict it.")
    info = {"model": model_for("SEARCH_MODEL"), "claim": claim, "cost_usd": 0.0}
    try:
        c = complete(ledger=ledger, stage="claims-search", model=info["model"], messages=[{"role": "user", "content": prompt}], max_tokens=1200, temperature=0)
        info["cost_usd"] = c.cost_usd
        it = parse_json(c.text)
    except (ModelError, ValueError) as e:
        info["error"] = f"{type(e).__name__}: {str(e)[:200]}"
        return [], info
    url, text = str(it.get("url") or ""), re.sub(r"\s+", " ", str(it.get("text") or "")).strip()
    info["supported"] = bool(it.get("supported"))
    if not info["supported"] or not url.startswith("http") or len(text) < 40:
        return [], info
    info["url"] = url
    return [{"title": str(it.get("title") or urlsplit(url).netloc)[:160], "url": url, "layer": "claim-search", "license": SEARCH_LICENSE, "passages": [text[:MAX_PARA_CHARS]]}], info


# ---- the resolver -----------------------------------------------------------------------------
def resolve(concept: dict) -> dict:
    """concept: {slug, name, topic, description}. Returns {sources, report}; ledger at examples/generated/<slug>/."""
    slug = concept["slug"]
    ledger = Ledger(REPO / "examples/generated" / slug / "ledger.jsonl")
    n0 = len(ledger.rows())
    rep: dict = {"layers_tried": [], "gate": [], "search_ran": False}
    cands = []
    wp = wikipedia(concept["name"])
    if wp:
        cands.append(wp)
    rep["layers_tried"].append("reference")
    al = allowlist(slug, concept["name"], concept.get("description") or "")
    cands += al
    rep["layers_tried"].append("allowlist")
    rep["candidates"] = [{"layer": s["layer"], "url": s["url"], "passages": len(s["passages"])} for s in cands]
    kept, g = gate(ledger, concept, cands, "sources-gate")
    rep["gate"].append({"layer": "reference+allowlist", **{k: v for k, v in g.items() if k != "scores"}})
    suff = sufficiency(ledger, concept, kept)
    rep["sufficiency"] = suff
    if suff["enough"] < ENOUGH_MIN:
        rep["search_ran"] = True
        found, sinfo = web_search(ledger, concept, suff["missing"])
        have = {s_['url'].split('#')[0] for s_ in kept}
        found = [s_ for s_ in found if s_['url'].split('#')[0] not in have]  # already grounded by a reference layer
        rep["search"] = sinfo
        rep["layers_tried"].append("search")
        more, g2 = gate(ledger, concept, found, "sources-gate-search")
        rep["gate"].append({"layer": "search", **{k: v for k, v in g2.items() if k != "scores"}})
        kept += more
    rep["kept_sources"] = [{"layer": s["layer"], "url": s["url"], "license": s["license"], "passages": len(s["passages"])} for s in kept]
    rep["kept_passages"] = sum(len(s["passages"]) for s in kept)
    rep["dropped_passages"] = sum(g["dropped"] for g in rep["gate"])
    rep["cost_usd"] = round(sum(r.get("cost_usd") or 0 for r in ledger.rows()[n0:]), 6)
    rep["skip_reason"] = None if len(kept) >= MIN_KEPT_SOURCES else f"{len(kept)} relevant source(s) < {MIN_KEPT_SOURCES}"
    return {"sources": kept, "report": rep}


def summary(res: dict) -> str:
    r = res["report"]
    L = [f"layers tried: {', '.join(r['layers_tried'])}  | search ran: {r['search_ran']}  | cost: ${r['cost_usd']:.4f}",
         f"candidates: {len(r['candidates'])} sources; kept {r['kept_passages']} passages, dropped {r['dropped_passages']}",
         f"sufficiency ({r['sufficiency']['model']}): enough={r['sufficiency']['enough']} missing={r['sufficiency']['missing']}"
         + (f"  FALLBACK: {r['sufficiency']['fallback']}" if r["sufficiency"]["fallback"] else "")]
    L += [f"  [{s['layer']:9}] {s['passages']} passages  {s['url']}  ({s['license'][:40]})" for s in r["kept_sources"]]
    if r.get("search", {}).get("error"):
        L.append(f"  search error: {r['search']['error']}")
    if r["skip_reason"]:
        L.append(f"SKIP: {r['skip_reason']}")
    return "\n".join(L)
