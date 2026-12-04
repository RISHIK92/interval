// Safe evaluator for the Expr mini-language (no eval, no Function).
// Grammar: expr = term (('+'|'-') term)* ; term = unary (('*'|'/') unary)* ;
// unary = '-' unary | primary ; primary = number | name | name '(' args ')' | '(' expr ')'.

export type Ast =
  | { t: "num"; v: number }
  | { t: "var"; name: string }
  | { t: "neg"; a: Ast }
  | { t: "bin"; op: "+" | "-" | "*" | "/"; a: Ast; b: Ast }
  | { t: "call"; fn: string; args: Ast[] };

const FUNCS: Record<string, (...a: number[]) => number> = {
  ceil: Math.ceil,
  floor: Math.floor,
  round: Math.round,
  min: Math.min,
  max: Math.max,
};
const ARITY: Record<string, [number, number]> = { ceil: [1, 1], floor: [1, 1], round: [1, 1], min: [1, 8], max: [1, 8] };

type Tok = { k: "num"; v: number } | { k: "id"; v: string } | { k: "op"; v: string };

function tokenize(src: string): Tok[] {
  const toks: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (/\s/.test(c)) { i++; continue; }
    const num = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(src.slice(i));
    if (num) { toks.push({ k: "num", v: Number(num[0]) }); i += num[0].length; continue; }
    const id = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i));
    if (id) { toks.push({ k: "id", v: id[0] }); i += id[0].length; continue; }
    if ("+-*/(),".includes(c)) { toks.push({ k: "op", v: c }); i++; continue; }
    if (c === "|")
      throw new Error(`Expr: '|' in "${src}": a display format belongs only inside {=...|fmt} in text. This field takes a bare expression: write just the expression, e.g. "${src.slice(0, i).trim()}"`);
    throw new Error(`Expr: unexpected character '${c}' at ${i} in "${src}"`);
  }
  return toks;
}

export function parseExpr(src: string): Ast {
  const toks = tokenize(src);
  let p = 0;
  const fail = (m: string): never => { throw new Error(`Expr: ${m} in "${src}"`); };
  const peekOp = (v: string) => { const t = toks[p]; return t !== undefined && t.k === "op" && t.v === v; };
  const expect = (v: string) => { if (!peekOp(v)) fail(`expected '${v}'`); p++; };

  function expr(): Ast {
    let a = term();
    while (peekOp("+") || peekOp("-")) {
      const op = (toks[p++] as { v: "+" | "-" }).v;
      a = { t: "bin", op, a, b: term() };
    }
    return a;
  }
  function term(): Ast {
    let a = unary();
    while (peekOp("*") || peekOp("/")) {
      const op = (toks[p++] as { v: "*" | "/" }).v;
      a = { t: "bin", op, a, b: unary() };
    }
    return a;
  }
  function unary(): Ast {
    if (peekOp("-")) { p++; return { t: "neg", a: unary() }; }
    return primary();
  }
  function primary(): Ast {
    const t = toks[p++];
    if (!t) return fail("unexpected end");
    if (t.k === "num") return { t: "num", v: t.v };
    if (t.k === "id") {
      if (peekOp("(")) {
        if (!(t.v in FUNCS)) fail(`unknown function '${t.v}'`);
        p++;
        const args: Ast[] = [];
        if (!peekOp(")")) {
          args.push(expr());
          while (peekOp(",")) { p++; args.push(expr()); }
        }
        expect(")");
        const [lo, hi] = ARITY[t.v]!;
        if (args.length < lo || args.length > hi) fail(`${t.v}() takes ${lo === hi ? lo : `${lo}-${hi}`} argument(s)`);
        return { t: "call", fn: t.v, args };
      }
      return { t: "var", name: t.v };
    }
    if (t.v === "(") { const e = expr(); expect(")"); return e; }
    return fail(`unexpected '${t.v}'`);
  }

  const ast = expr();
  if (p < toks.length) fail(`unexpected trailing input`);
  return ast;
}

export function exprVars(src: string): string[] {
  const out = new Set<string>();
  const walk = (a: Ast): void => {
    if (a.t === "var") out.add(a.name);
    else if (a.t === "neg") walk(a.a);
    else if (a.t === "bin") { walk(a.a); walk(a.b); }
    else if (a.t === "call") a.args.forEach(walk);
  };
  walk(parseExpr(src));
  return [...out];
}

function run(a: Ast, vars: Record<string, number>, src: string): number {
  switch (a.t) {
    case "num": return a.v;
    case "var": {
      const v = Object.hasOwn(vars, a.name) ? vars[a.name] : undefined;
      if (v === undefined) throw new Error(`Expr: unknown variable '${a.name}' in "${src}"`);
      return v;
    }
    case "neg": return -run(a.a, vars, src);
    case "bin": {
      const x = run(a.a, vars, src), y = run(a.b, vars, src);
      if (a.op === "+") return x + y;
      if (a.op === "-") return x - y;
      if (a.op === "*") return x * y;
      if (y === 0) throw new Error(`Expr: division by zero in "${src}"`);
      return x / y;
    }
    case "call": return FUNCS[a.fn]!(...a.args.map((x) => run(x, vars, src)));
  }
}

export function evalExpr(src: string, vars: Record<string, number> = {}): number {
  return run(parseExpr(src), vars, src);
}

export type Fmt = "int" | "k" | "1dp" | "pct" | "raw";

function trim1(n: number): string {
  return n.toFixed(1).replace(/\.0$/, "");
}

export function format(n: number, fmt: Fmt | string = "raw"): string {
  switch (fmt) {
    case "int": return Math.round(n).toLocaleString("en-US");
    case "k": {
      const a = Math.abs(n);
      if (a < 1000) return String(Math.round(n));
      if (a < 1_000_000) return `${trim1(n / 1000)}k`;
      return `${trim1(n / 1_000_000)}M`;
    }
    case "1dp": return n.toFixed(1);
    // One decimal, trimmed: a 0.1% error budget must not read "0%" (golden-1, slos-and-error-budgets).
    case "pct": return `${trim1(n * 100)}%`;
    case "raw": return String(Number(n.toFixed(6)));
    default:
      throw new Error(`Expr: unknown format '${fmt}'. Formats are int, k, 1dp, pct, raw; write a unit as plain text after the value, e.g. {=x|int} ${fmt}`);
  }
}

export type FillCtx = {
  slots?: Record<string, string>;
  words?: Record<string, string>;
  vars?: Record<string, number>;
};

// Replace {slot}, {w:word} and {=expr|fmt} in text.
// A slot or word lands mid-sentence or at its start; the drafted template can't know which
// value it gets ("your app", "the database", "API gateway"), so the article in front of it
// and the capital at a sentence start are fixed here. Only article-led values are capitalized:
// a product name keeps its own case ("nginx").
const LEADS_WITH_ARTICLE = /^(your|the|a|an|our|my|their|its|this) /i;
const STARTS_WITH_VOWEL = /^[aeio]/i; // "u" is left out: "a user", "a unique key"

function fitWord(value: string, before: string, after: string, article: string | undefined): string {
  let out = article ?? "";
  let v = value;
  if (article !== undefined) {
    const a = article.trim();
    if (/^the$/i.test(a) && /^the /i.test(v)) {
      v = v.slice(4);
    } else if (/^an?$/i.test(a)) {
      const an = STARTS_WITH_VOWEL.test(v) ? "an" : "a";
      out = (a[0] === "A" ? an[0]!.toUpperCase() + an.slice(1) : an) + " ";
    }
  } else if (LEADS_WITH_ARTICLE.test(v) && after.trim() !== "" && (before.trim() === "" || /[.!?]\s*$/.test(before))) {
    v = v[0]!.toUpperCase() + v.slice(1); // v is non-empty: it matched LEADS_WITH_ARTICLE
  }
  return out + v;
}

export function fill(text: string, ctx: FillCtx): string {
  return text.replace(/(\b(?:[Aa]n?|[Tt]he) )?\{([^{}]*)\}/g, (m: string, article: string | undefined, inner: string, offset: number) => {
    const before = text.slice(0, offset);
    const after = text.slice(offset + m.length);
    if (inner.startsWith("=")) {
      const body = inner.slice(1);
      const bar = body.lastIndexOf("|");
      const src = bar >= 0 ? body.slice(0, bar) : body;
      const fmt = bar >= 0 ? body.slice(bar + 1).trim() : "raw";
      try {
        return (article ?? "") + format(evalExpr(src, ctx.vars ?? {}), fmt);
      } catch (e) {
        // Name the placeholder in the example, so the fix can be copied as is.
        throw new Error((e as Error).message.replace("{=x|int}", `{=${src.trim()}|int}`));
      }
    }
    if (inner.startsWith("w:")) {
      const k = inner.slice(2);
      const v = ctx.words && Object.hasOwn(ctx.words, k) ? ctx.words[k] : undefined;
      if (v === undefined) throw new Error(`fill: unknown word '${k}' in "${text}"`);
      return fitWord(v, before, after, article);
    }
    const v = ctx.slots && Object.hasOwn(ctx.slots, inner) ? ctx.slots[inner] : undefined;
    if (v === undefined) throw new Error(`fill: unknown slot '${inner}' in "${text}"`);
    return fitWord(v, before, after, article);
  });
}
