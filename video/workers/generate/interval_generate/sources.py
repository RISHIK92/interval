"""Source resolver, one per concept: where a video's grounding passages come from.

Layers (free, disk-cached, fail-soft, in this order): allowlist (official docs), wikipedia (broader: top hits for the
name plus the best hit per alias), system-design-primer, mdn, rfc (IETF datatracker), stackexchange. Concept aliases
and description come from the Interval seed concepts.yaml (read-only) and drive queries and ranking. At most GATE_MAX
candidate passages, ranked by keyword overlap, go to the relevance gate (Decisions call, one noul question per passage) (Decisions call, one noul question per passage); (3) a sufficiency
decision (SUFFICIENCY_MODEL, pplx-decider); (4) only when it says "not enough", a Perplexity Sonar web search
(SEARCH_MODEL), whose passages pass the same gate. Interval's own tagged articles are NOT grounding any
more; they become `further_reading` links (title + url) elsewhere (worker.py).

Politeness: User-Agent "IntervalExplainerBot/0.1" (no contact details), robots.txt honoured for
allowlist fetches (Wikipedia is read through its official API), 30-day cache at state/source_cache.
Every model call goes through the gateway ledger under stage names `sources-*`. API keys never printed.
"""
from __future__ import annotations

import hashlib
from typing import Any
import html as htmllib
import json
import os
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
MAX_PARA_CHARS, WIKI_MAX, PAGE_MAX, GATE_MAX = 1500, 6, 6, 40
MIN_KEPT_SOURCES = 1  # owner, 2026-12-01: one relevant source is enough (was 2)
LEGACY_GATE_MAX = 24  # the old cap; used only for the old layer set (--layers wikipedia-top1,allowlist)
FAIL_TTL_S = 6 * 3600  # failed fetches (rate limits, outages) are retried after 6 h, not 30 days
SRC_RAW_MAX = 12  # raw passages kept per source before ranking
LAYERS_ALL = ["allowlist", "wikipedia", "system-design-primer", "mdn", "rfc", "stackexchange"]
CONCEPTS_YAML = Path(os.environ.get("INTERVAL_CONCEPTS_YAML", REPO.parent / "workers/jobs/seeds/concepts.yaml"))
WIKI_LICENSE = "CC BY-SA 4.0"
SDP_LICENSE = "CC BY 4.0 (System Design Primer, Donne Martin)"
MDN_LICENSE = "CC BY-SA 2.5 (MDN Web Docs content)"
RFC_LICENSE = "IETF Trust Legal Provisions (RFC text; quoted for grounding only)"
SE_LICENSE = "CC BY-SA (version per post; see the post)"
SEARCH_LICENSE = "unknown (web page found by search; grounding only, narration is our own words)"
STOP = set("a an the of and or to in on for is are vs versus with how what why".split())


# ---- polite, cached fetching ------------------------------------------------------------
_FAILS: list[str] = []  # failure notes since the last reset; the layer runner reads them into the report


def _cache_path(url: str) -> Path:
    return CACHE_DIR / (hashlib.sha256(url.encode()).hexdigest()[:32] + ".json")


_LAST: dict[str, float] = {}


def _get(url: str, host: str) -> httpx.Response:
    """One GET, about 1 request/s to Wikipedia and 3/s elsewhere; a 429 is retried once after Retry-After (capped at 30 s)."""
    for attempt in (0, 1):
        gap = 1.0 if host.endswith("wikipedia.org") else 0.35
        time.sleep(max(0.0, gap - (time.time() - _LAST.get(host, 0.0))))
        r = httpx.get(url, headers={"User-Agent": UA, "Accept": "text/html,application/json"}, timeout=30, follow_redirects=True)
        _LAST[host] = time.time()
        if r.status_code != 429 or attempt:
            return r
        time.sleep(min(float(r.headers.get("retry-after", "3") or 3), 30.0))
    return r


def fetch(url: str, *, robots: bool = False) -> str | None:
    """GET `url` as text (None if blocked/failed). Cached by URL for 30 days, failures too."""
    p = _cache_path(url)
    try:
        c = json.loads(p.read_text())
        if time.time() - c["t"] < (TTL_S if c["text"] is not None else FAIL_TTL_S):
            if c["text"] is None:
                _FAILS.append(f"cached failure {urlsplit(url).netloc}")
            return c["text"]
    except (OSError, ValueError, KeyError):
        pass
    text: str | None = None
    host = urlsplit(url).netloc
    if not robots or _robots_ok(url):
        try:
            r = _get(url, host)
            text = r.text if r.status_code == 200 else None
            if text is None:
                _FAILS.append(f"HTTP {r.status_code} {host}")
        except httpx.HTTPError as e:
            _FAILS.append(f"{type(e).__name__} {host}")
    else:
        _FAILS.append(f"robots.txt disallows {host}")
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
def allowlist(slug: str, name: str, description: str, aliases: tuple = ()) -> list[dict]:
    cfg = yaml.safe_load((Path(__file__).parent / "sources_allowlist.yaml").read_text())
    want = _tokens(f"{slug.replace('-', ' ')} {name} {description} {' '.join(aliases)}")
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


# ---- concept metadata, matching and ranking (aliases drive every layer) ------------------------
_META: dict | None = None


def concept_meta(slug: str) -> dict:
    """{aliases, description} for `slug` from the Interval seed concepts.yaml (read-only). {} if unavailable."""
    global _META
    if _META is None:
        try:
            _META = {c["slug"]: c for c in (yaml.safe_load(CONCEPTS_YAML.read_text()) or {}).get("concepts", [])}
        except (OSError, ValueError, yaml.YAMLError, KeyError, TypeError):
            _META = {}
    c = _META.get(slug) or {}
    return {"aliases": [str(a) for a in (c.get("aliases") or [])], "description": c.get("description") or ""}


def _norm(s: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[-_/]", " ", s.lower())).strip()


def _phrases(concept: dict) -> list[str]:
    seen, out = set(), []
    for p in [concept["name"], *(concept.get("aliases") or [])]:
        n = _norm(p)
        if len(n) >= 3 and n not in seen:
            seen.add(n)
            out.append(n)
    return out


def _matches(text: str, concept: dict) -> bool:
    """True if `text` contains the concept name or any alias as whole words (plural tolerant)."""
    t = _norm(text)
    return any(re.search(rf"(?<![a-z0-9]){re.escape(p)}(?:e?s)?(?![a-z0-9])", t) for p in _phrases(concept))


def _score(text: str, concept: dict) -> int:
    """Keyword overlap with name and aliases (weight 2), description (weight 1) and a phrase-match bonus."""
    toks = _tokens(text)
    key = _tokens(" ".join([concept["name"], *(concept.get("aliases") or [])]))
    return 2 * len(key & toks) + len(_tokens(concept.get("description") or "") & toks) + (3 if _matches(text, concept) else 0)


def _top(paras: list[str], concept: dict, n: int = SRC_RAW_MAX) -> list[str]:
    """Best `n` paragraphs by overlap, returned in document order, each cut to MAX_PARA_CHARS."""
    idx = sorted(range(len(paras)), key=lambda i: -_score(paras[i], concept))[:n]
    return [paras[i][:MAX_PARA_CHARS] for i in sorted(idx)]


def _getjson(url: str) -> dict:
    try:
        d = json.loads(fetch(url) or "null")
    except ValueError:
        return {}
    return d if isinstance(d, dict) else {}


# ---- layer: wikipedia, broader ---------------------------------------------------------------
def _wiki_pages(url_q: str) -> list[str]:
    return [p["title"] for p in (_getjson(url_q).get("pages") or []) if p.get("title")]


def wikipedia_broad(concept: dict) -> list[dict]:
    """Top 3 search hits for the name plus the best hit per alias (deduped); only sections whose heading or
    text matches the concept terms. CC BY-SA 4.0."""
    titles = _wiki_pages(f"https://en.wikipedia.org/w/rest.php/v1/search/page?q={quote(concept['name'])}&limit=3")
    for a in (concept.get("aliases") or [])[:6]:
        titles += _wiki_pages(f"https://en.wikipedia.org/w/rest.php/v1/search/page?q={quote(a)}&limit=1")
    out, seen = [], set()
    for title in titles:
        if title.lower() in seen:
            continue
        seen.add(title.lower())
        d = _getjson(f"https://en.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&format=json&redirects=1&titles={quote(title)}")
        try:
            page = next(iter(d["query"]["pages"].values()))
            text = page.get("extract") or ""
        except (KeyError, StopIteration):
            continue
        if re.search(r"\b(may|can) (also )?refer to\b", text[:300]):
            continue  # disambiguation page
        parts = re.split(r"\n\s*=+\s*(.+?)\s*=+\s*\n", "\n" + text)  # [lead, heading, body, heading, body ...]
        secs = [("", parts[0])] + [(parts[i], parts[i + 1]) for i in range(1, len(parts) - 1, 2)]
        title_hit = _matches(title, concept)
        paras = []
        for n, (head, body) in enumerate(secs):
            if head.lower() in ("see also", "references", "external links", "further reading", "notes", "citations"):
                continue
            head_hit = bool(head) and _matches(head, concept)
            for k, p in enumerate(re.sub(r"\s+", " ", x).strip() for x in re.split(r"\n\s*\n|\n", body)):
                if len(p) < 80:
                    continue
                if head_hit or _matches(p, concept) or (n == 0 and k < 2 and title_hit):
                    paras.append(p)
        if paras:
            out.append({"title": f"Wikipedia: {title}", "url": "https://en.wikipedia.org/wiki/" + quote(title.replace(" ", "_")), "layer": "wikipedia", "license": WIKI_LICENSE, "passages": _top(paras, concept)})
    return out


def wikipedia_top1(concept: dict) -> list[dict]:
    """The old behaviour: top hit only, first 10 paragraphs."""
    w = wikipedia(concept["name"])
    return [{**w, "layer": "wikipedia"}] if w else []


# ---- layer: System Design Primer ---------------------------------------------------------------
SDP_URL = "https://raw.githubusercontent.com/donnemartin/system-design-primer/master/README.md"


def _strip_md(s: str) -> str:
    s = re.sub(r"!\[[^\]]*\]\([^)]*\)", "", s)  # images
    s = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", s)  # [text](url) -> text
    s = re.sub(r"\[([^\]]*)\]\[[^\]]*\]", r"\1", s)  # [text][ref] -> text
    s = re.sub(r"<[^>]+>", " ", s)
    s = re.sub(r"https?://\S+", "", s)
    s = re.sub(r"(\*\*|__|`)", "", s)
    s = re.sub(r"(?<!\w)[*_](?=\S)|(?<=\S)[*_](?!\w)", "", s)
    return re.sub(r"\s+", " ", s).strip()


def system_design_primer(concept: dict) -> list[dict]:
    md = fetch(SDP_URL)
    if not md:
        return []
    md = re.sub(r"```.*?```", "", md, flags=re.S)
    lines = md.splitlines()
    heads = [(i, len(m.group(1)), m.group(2).strip()) for i, l in enumerate(lines) if (m := re.match(r"^(#{1,6})\s+(.*)$", l))]
    out = []
    for hi, (i, lvl, title) in enumerate(heads):
        if not _matches(_strip_md(title), concept):
            continue
        end = next((j for j, l2, _ in heads[hi + 1:] if l2 <= lvl), len(lines))  # include deeper subsections
        paras = []
        for block in re.split(r"\n\s*\n|\n(?=#)", "\n".join(lines[i + 1:end])):
            rows = [l for l in block.splitlines() if not re.match(r"^\s*(\||#|[-|: ]+$)", l)]
            t = _strip_md(" ".join(re.sub(r"^\s*([*+-]|\d+\.)\s+", "", l) for l in rows))
            if len(t) >= 80 and len(t.split()) >= 12:
                paras.append(t)
        if paras:
            anchor = re.sub(r"[^a-z0-9 -]", "", _strip_md(title).lower()).replace(" ", "-")
            out.append({"title": f"System Design Primer: {_strip_md(title)}", "url": f"https://github.com/donnemartin/system-design-primer#{anchor}", "layer": "system-design-primer", "license": SDP_LICENSE, "passages": _top(paras, concept)})
    return out[:4]


# ---- layer: MDN --------------------------------------------------------------------------------
WEBISH = re.compile(r"http|cors|cookie|browser|\bweb|\burl|header|etag|cache-control|websocket|\bdom\b|\bcsp\b|same.origin|\bcdn\b|\brest\b|\bapi\b", re.I)


def mdn(concept: dict) -> list[dict]:
    """Top 2 MDN docs for the name. Run only for web/HTTP-ish concepts (topic backend, or a web word in the
    name, aliases or description): MDN has nothing for a B-tree and the gate slots are better spent."""
    if not (concept.get("topic") == "backend" or WEBISH.search(" ".join([concept["name"], concept.get("description") or "", *(concept.get("aliases") or [])]))):
        return []
    docs = _getjson(f"https://developer.mozilla.org/api/v1/search?q={quote(concept['name'])}&locale=en-US").get("documents") or []
    if not docs and concept.get("aliases"):
        docs = _getjson(f"https://developer.mozilla.org/api/v1/search?q={quote(concept['aliases'][0])}&locale=en-US").get("documents") or []
    out = []
    for d in docs[:2]:
        url = "https://developer.mozilla.org" + d["mdn_url"]
        html = fetch(url, robots=True)
        paras = html_paragraphs(html) if html else []
        if paras:
            out.append({"title": f"MDN: {d.get('title') or d['mdn_url']}", "url": url, "layer": "mdn", "license": MDN_LICENSE, "passages": _top(paras, concept)})
    return out


# ---- layer: IETF RFCs --------------------------------------------------------------------------
def _rfc_sections(html: str) -> tuple[list[str], list[str]]:
    t = _Text()
    t.feed(html)
    t._flush()
    items = t.out
    def after(pat: str) -> list[str]:
        for i, it in enumerate(items):
            if re.fullmatch(pat, it, re.I):
                got = []
                for nxt in items[i + 1:i + 40]:
                    if len(nxt) < 70 and re.match(r"^(\d+(\.\d+)*\.?\s+\S|Status of This Memo|Copyright|Table of Contents)", nxt):
                        break
                    if len(nxt) >= 80 and len(nxt.split()) >= 12:
                        got.append(nxt[:MAX_PARA_CHARS])
                return got[:4]
        return []
    return after(r"Abstract"), after(r"(\d+\.?\s*)?Introduction")


def rfc(concept: dict) -> list[dict]:
    """datatracker search by title (name, then aliases) for up to 3 RFCs; abstract and introduction from rfc-editor."""
    found: dict[int, dict] = {}
    for term in [concept["name"], *(concept.get("aliases") or [])][:4]:
        d = _getjson(f"https://datatracker.ietf.org/api/v1/doc/document/?title__icontains={quote(term)}&type=rfc&limit=3")
        for o in d.get("objects") or []:
            if o.get("rfc"):
                found.setdefault(int(o["rfc"]), o)
        if len(found) >= 3:
            break
    out = []
    for n, o in sorted(found.items(), reverse=True)[:3]:  # newest first (older ones are often obsoleted)
        url = f"https://www.rfc-editor.org/rfc/rfc{n}.html"
        html = fetch(url, robots=True)
        abstract, intro = _rfc_sections(html) if html else ([], [])
        if not abstract and o.get("abstract"):
            abstract = [re.sub(r"\s+", " ", o["abstract"]).strip()]
        paras = [p for p in abstract + intro if len(p) >= 80]
        if paras:
            out.append({"title": f"RFC {n}: {o.get('title') or ''}".strip(), "url": url, "layer": "rfc", "license": RFC_LICENSE, "passages": paras[:SRC_RAW_MAX]})
    return out


# ---- layer: Stack Exchange ---------------------------------------------------------------------
SE_SITES = {"softwareengineering": "softwareengineering.stackexchange.com", "stackoverflow": "stackoverflow.com"}


def stackexchange(concept: dict) -> list[dict]:
    """Top 2 questions (by votes, title/tags must match the concept) across softwareengineering and stackoverflow,
    each with its accepted (else top-voted) answer. At most 2 search + 2 answer calls (quota ~300/day, no key)."""
    qs = []
    for site in SE_SITES:
        d = _getjson(f"https://api.stackexchange.com/2.3/search/advanced?order=desc&sort=votes&q={quote(concept['name'])}&site={site}&pagesize=5")
        for q in d.get("items") or []:
            if _matches(htmllib.unescape(q.get("title", "")) + " " + " ".join(q.get("tags") or []), concept):
                qs.append((site, q))
    qs = sorted(qs, key=lambda x: -x[1].get("score", 0))[:2]
    out = []
    for site in {s for s, _ in qs}:
        ids = [q["question_id"] for s, q in qs if s == site]
        d = _getjson(f"https://api.stackexchange.com/2.3/questions/{';'.join(map(str, ids))}/answers?order=desc&sort=votes&site={site}&filter=withbody")
        best: dict[int, dict] = {}
        for a in d.get("items") or []:  # sorted by votes; an accepted answer wins over a higher-voted one
            cur = best.get(a["question_id"])
            if cur is None or (a.get("is_accepted") and not cur.get("is_accepted")):
                best[a["question_id"]] = a
        for s, q in qs:
            a = best.get(q["question_id"]) if s == site else None
            if not a:
                continue
            body = re.sub(r"<pre.*?</pre>", " ", a.get("body", ""), flags=re.S)
            paras = html_paragraphs(body)
            if not paras:
                continue
            lic = a.get("content_license") or q.get("content_license") or SE_LICENSE
            out.append({"title": "Stack Exchange: " + htmllib.unescape(q["title"]), "url": f"https://{SE_SITES[site]}/a/{a['answer_id']}", "layer": "stackexchange",
                        "license": lic, "passages": _top(paras, concept, 8)})
    return out


# ---- relevance gate -----------------------------------------------------------------------
def _noul(instr: str) -> dict:
    return {"type": "noul", "instructions": instr, "criteria": {"true": "yes", "false": "no"}}


def gate(ledger: Ledger, concept: dict, cands: list[dict], stage: str, gate_max: int = GATE_MAX) -> tuple[list[dict], dict]:
    """Keep passages the decision model scores >= GATE_MIN on 'explains, not just mentions'."""
    flat = [(si, pi) for si, s in enumerate(cands) for pi in range(len(s["passages"]))][:gate_max]
    info = {"candidates": len(flat), "kept": 0, "dropped": 0, "cost_usd": 0.0, "scores": [], "by_layer": {}}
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
        bl = info["by_layer"].setdefault(cands[si]["layer"], {"candidates": 0, "kept": 0, "dropped": 0})
        bl["candidates"] += 1
        bl["kept" if sc >= GATE_MIN else "dropped"] += 1
        if sc >= GATE_MIN:
            keep.setdefault(si, []).append(cands[si]["passages"][pi])
    out = [{**{k: v for k, v in cands[si].items() if k != "passages"}, "passages": ps[:WIKI_MAX if cands[si]["layer"] in ("reference", "wikipedia") else PAGE_MAX]} for si, ps in sorted(keep.items())]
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
def _web_search_live(ledger: Ledger, concept: dict, missing: str) -> tuple[list[dict], dict]:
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


def _claim_search_live(ledger: Ledger, concept: str, claim: str) -> tuple[list[dict], dict]:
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


def needs_search(enough: float, kept_sources: int) -> bool:
    """Web search fills a gap: the passages aren't enough, or there are too few distinct
    sources to ground a video at all (golden-1: tail-latency had 1 source judged enough)."""
    return enough < ENOUGH_MIN or kept_sources < MIN_KEPT_SOURCES


# ---- search cache --------------------------------------------------------------------------
# Paid searches (Sonar, about $0.005 each) are cached like page fetches: golden runs repeat the
# same concepts and paid for the same searches every time (owner, 2026-12-01: 76% of spend).
def _cached_search(kind: str, key: list[str], live: Any) -> tuple[list[dict], dict]:
    if model_for("SEARCH_MODEL").strip().lower() in ("none", "off", ""):
        return [], {"skipped": "search off (VIDEO_SEARCH_MODEL=none)", "cost_usd": 0.0}
    path = CACHE_DIR / f"search-{kind}-{hashlib.sha256(json.dumps([model_for('SEARCH_MODEL'), *key]).encode()).hexdigest()[:32]}.json"
    try:
        c = json.loads(path.read_text())
        if time.time() - c["t"] < TTL_S:
            return c["sources"], {**c["info"], "cost_usd": 0.0, "cached": True}
    except (OSError, ValueError, KeyError):
        pass
    found, info = live()
    if not info.get("error"):  # failures (quota, outages) are retried next time
        CACHE_DIR.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps({"t": time.time(), "sources": found, "info": info}))
    return found, info


def claim_search(ledger: Ledger, concept: str, claim: str) -> tuple[list[dict], dict]:
    return _cached_search("claim", [concept, claim], lambda: _claim_search_live(ledger, concept, claim))


def web_search(ledger: Ledger, concept: dict, missing: str) -> tuple[list[dict], dict]:
    return _cached_search("concept", [concept["name"], missing], lambda: _web_search_live(ledger, concept, missing))


# ---- free claim search ---------------------------------------------------------------------
CLAIM_OVERLAP = 0.5  # share of the claim's content words a paragraph must contain


def free_claim_search(concept: str, claim: str) -> list[dict]:
    """A weak claim looked up on Wikipedia before any paid search: pages found by the concept
    plus the claim's key words; paragraphs sharing most of the claim's content words are kept.
    The fact-check then decides whether they support it. CC BY-SA 4.0, free."""
    words = [t for t in _tokens(claim) if len(t) > 3]
    if not words:
        return []
    q = quote(" ".join([concept, *sorted(words, key=len, reverse=True)[:5]]))
    out = []
    for title in _wiki_pages(f"https://en.wikipedia.org/w/rest.php/v1/search/page?q={q}&limit=2"):
        d = _getjson(f"https://en.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&format=json&redirects=1&titles={quote(title)}")
        try:
            text = next(iter(d["query"]["pages"].values())).get("extract") or ""
        except (KeyError, StopIteration, AttributeError):
            continue
        want = set(words)
        paras = [p for p in (re.sub(r"\s+", " ", x).strip() for x in re.split(r"\n\s*\n|\n", text)) if len(p) >= 40 and len(want & _tokens(p)) >= CLAIM_OVERLAP * len(want)]
        if paras:
            out.append({"title": f"Wikipedia: {title}", "url": "https://en.wikipedia.org/wiki/" + quote(title.replace(" ", "_")), "layer": "claim-wikipedia", "license": WIKI_LICENSE, "passages": paras[:3]})
    return out


# ---- the resolver -----------------------------------------------------------------------------
def _layer_fns(concept: dict) -> dict:
    return {
        "allowlist": lambda: allowlist(concept["slug"], concept["name"], concept.get("description") or "", tuple(concept.get("aliases") or [])),
        "wikipedia": lambda: wikipedia_broad(concept),
        "wikipedia-top1": lambda: wikipedia_top1(concept),
        "system-design-primer": lambda: system_design_primer(concept),
        "mdn": lambda: mdn(concept),
        "rfc": lambda: rfc(concept),
        "stackexchange": lambda: stackexchange(concept),
    }


def _enrich(concept: dict) -> dict:
    m = concept_meta(concept["slug"])
    return {**concept, "aliases": concept.get("aliases") or m["aliases"], "description": concept.get("description") or m["description"]}


def _cap(concept: dict, cands: list[dict], n: int) -> list[dict]:
    """Keep the `n` best passages overall by keyword overlap (ties: earlier layer first); source order is preserved."""
    flat = [(si, pi) for si, s in enumerate(cands) for pi in range(len(s["passages"]))]
    if len(flat) <= n:
        return cands
    keep = set(sorted(flat, key=lambda x: (-_score(cands[x[0]]["passages"][x[1]], concept), x))[:n])
    return [{**s, "passages": [p for pi, p in enumerate(s["passages"]) if (si, pi) in keep]} for si, s in enumerate(cands) if any((si, pi) in keep for pi in range(len(s["passages"])))]


def resolve(concept: dict, *, search: bool = True, layers: list[str] | None = None) -> dict:
    """concept: {slug, name, topic, description}. Returns {sources, report}; ledger at examples/generated/<slug>/.
    search=False never calls the paid web search; the report says whether it would have run. `layers` picks and
    orders the free layers (default LAYERS_ALL; ["wikipedia-top1", "allowlist"] reproduces the old behaviour)."""
    concept = _enrich(concept)
    slug = concept["slug"]
    layers = layers or LAYERS_ALL
    legacy = layers == ["wikipedia-top1", "allowlist"]
    ledger = Ledger(REPO / "examples/generated" / slug / "ledger.jsonl")
    n0 = len(ledger.rows())
    rep: dict = {"layers_tried": [], "layers": {}, "gate": [], "search_ran": False, "search_enabled": search, "aliases": concept["aliases"]}
    cands, fns, seen = [], _layer_fns(concept), set()
    for name in layers:
        _FAILS.clear()
        info = {"sources": 0, "raw_passages": 0, "candidates": 0, "kept": 0, "dropped": 0}
        try:
            got = fns[name]()
        except Exception as e:  # fail soft: a broken layer is no sources, recorded in the report
            got, info["error"] = [], f"{type(e).__name__}: {str(e)[:200]}"
        fresh = []
        for s in got:
            u = s["url"].split("#")[0]
            if u not in seen or "#" in s["url"]:
                seen.add(u)
                fresh.append(s)
        cands += fresh
        info["sources"], info["raw_passages"] = len(fresh), sum(len(s["passages"]) for s in fresh)
        if _FAILS:
            info["fetch_failures"] = sorted(set(_FAILS))[:6]
        rep["layers"][name] = info
        rep["layers_tried"].append(name)
    rep["candidates"] = [{"layer": s["layer"], "url": s["url"], "passages": len(s["passages"])} for s in cands]
    gmax = LEGACY_GATE_MAX if legacy else GATE_MAX
    sent = cands[:] if legacy else _cap(concept, cands, gmax)
    kept, g = gate(ledger, concept, sent, "sources-gate", gmax)
    for lay, bl in g["by_layer"].items():
        rep["layers"].setdefault(lay, {}).update(bl)
    rep["gate"].append({"layer": "free layers", **{k: v for k, v in g.items() if k not in ("scores", "by_layer")}})
    suff = sufficiency(ledger, concept, kept)
    rep["sufficiency"] = suff
    rep["search_would_run"] = needs_search(suff["enough"], len(kept))
    if rep["search_would_run"] and search:
        rep["search_ran"] = True
        found, sinfo = web_search(ledger, concept, suff["missing"])
        have = {s_['url'].split('#')[0] for s_ in kept}
        found = [s_ for s_ in found if s_['url'].split('#')[0] not in have]  # already grounded by a reference layer
        rep["search"] = sinfo
        rep["layers_tried"].append("search")
        more, g2 = gate(ledger, concept, found, "sources-gate-search")
        rep["gate"].append({"layer": "search", **{k: v for k, v in g2.items() if k not in ("scores", "by_layer")}})
        rep["layers"]["search"] = {"sources": len(found), "raw_passages": sum(len(s_["passages"]) for s_ in found), **g2["by_layer"].get("search", {"candidates": 0, "kept": 0, "dropped": 0})}
        kept += more
    rep["kept_sources"] = [{"layer": s["layer"], "url": s["url"], "license": s["license"], "passages": len(s["passages"])} for s in kept]
    rep["kept_passages"] = sum(len(s["passages"]) for s in kept)
    rep["dropped_passages"] = sum(g["dropped"] for g in rep["gate"])
    rep["cost_usd"] = round(sum(r.get("cost_usd") or 0 for r in ledger.rows()[n0:]), 6)
    rep["skip_reason"] = None if len(kept) >= MIN_KEPT_SOURCES else f"{len(kept)} relevant source(s) < {MIN_KEPT_SOURCES}"
    return {"sources": kept, "report": rep}


def summary(res: dict, passages: bool = False) -> str:
    r = res["report"]
    L = [f"layers tried: {', '.join(r['layers_tried'])}  | search ran: {r['search_ran']}  | search would run: {r['search_would_run']}  | cost: ${r['cost_usd']:.4f}",
         f"candidates: {len(r['candidates'])} sources; kept {r['kept_passages']} passages, dropped {r['dropped_passages']}",
         f"sufficiency ({r['sufficiency']['model']}): enough={r['sufficiency']['enough']} missing={r['sufficiency']['missing']}"
         + (f"  FALLBACK: {r['sufficiency']['fallback']}" if r["sufficiency"]["fallback"] else "")]
    L.append(f"  {'layer':22} {'srcs':>4} {'raw':>4} {'->gate':>6} {'kept':>4} {'drop':>4}")
    for n, i in r["layers"].items():
        L.append(f"  {n:22} {i.get('sources', 0):>4} {i.get('raw_passages', 0):>4} {i.get('candidates', 0):>6} {i.get('kept', 0):>4} {i.get('dropped', 0):>4}"
                 + (f"  ERROR {i['error']}" if i.get("error") else "") + (f"  fetch: {'; '.join(i['fetch_failures'])}" if i.get("fetch_failures") else ""))
    for s in res["sources"]:
        L.append(f"  [{s['layer']:9}] {len(s['passages'])} passages  {s['url']}  ({s['license'][:40]})")
        if passages:
            L += [f"      - {p[:160]}" for p in s["passages"]]
    if r.get("search", {}).get("error"):
        L.append(f"  search error: {r['search']['error']}")
    if r["skip_reason"]:
        L.append(f"SKIP: {r['skip_reason']}")
    return "\n".join(L)
