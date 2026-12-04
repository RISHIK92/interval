import { describe, expect, it } from "vitest";
import { evalExpr, exprVars, fill, format } from "./expr";

describe("evalExpr", () => {
  it("precedence, parens, unary minus", () => {
    expect(evalExpr("1 + 2 * 3")).toBe(7);
    expect(evalExpr("(1 + 2) * 3")).toBe(9);
    expect(evalExpr("-2 * -3")).toBe(6);
    expect(evalExpr("--4")).toBe(4);
    expect(evalExpr("10 - 4 - 3")).toBe(3);
    expect(evalExpr("8 / 4 / 2")).toBe(1);
    expect(evalExpr(".5 + 1.5")).toBe(2);
  });
  it("variables and functions", () => {
    expect(evalExpr("ceil(users / cap)", { users: 50000, cap: 12000 })).toBe(5);
    expect(evalExpr("floor(2.9) + round(2.5)")).toBe(5);
    expect(evalExpr("min(3, 1, 2) + max(1, 9)")).toBe(10);
    expect(evalExpr("max(a, -b)", { a: -1, b: 5 })).toBe(-1);
  });
  it("errors", () => {
    expect(() => evalExpr("x + 1")).toThrow(/unknown variable 'x'/);
    expect(() => evalExpr("toString")).toThrow(/unknown variable/);
    expect(() => evalExpr("1 +")).toThrow(/unexpected end/);
    expect(() => evalExpr("(1")).toThrow(/expected '\)'/);
    expect(() => evalExpr("1 2")).toThrow(/trailing/);
    expect(() => evalExpr("1 $ 2")).toThrow(/unexpected character/);
    expect(() => evalExpr("sqrt(4)")).toThrow(/unknown function/);
    expect(() => evalExpr("ceil(1, 2)")).toThrow(/argument/);
    expect(() => evalExpr("min()")).toThrow(/argument/);
    expect(() => evalExpr("1 / 0")).toThrow(/division by zero/);
    expect(() => evalExpr("constructor.x")).toThrow();
  });
  it("lists variables", () => {
    expect(exprVars("a + max(b, a) * 2").sort()).toEqual(["a", "b"]);
  });
});

describe("format", () => {
  it("int", () => {
    expect(format(50000, "int")).toBe("50,000");
    expect(format(1234567.6, "int")).toBe("1,234,568");
  });
  it("k", () => {
    expect(format(50000, "k")).toBe("50k");
    expect(format(8300, "k")).toBe("8.3k");
    expect(format(950, "k")).toBe("950");
    expect(format(2_500_000, "k")).toBe("2.5M");
  });
  it("1dp, pct, raw", () => {
    expect(format(8.34, "1dp")).toBe("8.3");
    expect(format(3, "1dp")).toBe("3.0");
    expect(format(0.74, "pct")).toBe("74%");
    expect(format(0.1 + 0.2)).toBe("0.3");
    expect(format(42, "raw")).toBe("42");
    expect(() => format(1, "nope")).toThrow(/unknown format/);
  });
});

describe("fill", () => {
  const ctx = { slots: { tech: "nginx" }, words: { thing: "cart" }, vars: { users: 50000, hit: 0.74 } };
  it("replaces slots, words and exprs", () => {
    expect(fill("{tech} serves {w:thing} for {=users|int} users ({=hit|pct}, {=users/1000})", ctx)).toBe(
      "nginx serves cart for 50,000 users (74%, 50)",
    );
  });
  it("fits a slot or word into its sentence: capital at a start, a/an, no doubled 'the'", () => {
    // Review of all 26 videos (2026-12-04): "your app opens…" at a line start,
    // "A order pipeline", "Put a API gateway", "The the database".
    const c = { slots: { project: "your app", db: "the database", gw: "API gateway", tech: "nginx" }, words: { event: "order" } };
    expect(fill("{project} opens. {project} grows", c)).toBe("Your app opens. Your app grows");
    expect(fill("On {project}, {db} waits: {db} again", c)).toBe("On your app, the database waits: the database again");
    expect(fill("A {w:event} pipeline and a {gw}", c)).toBe("An order pipeline and an API gateway");
    expect(fill("The {db} and the {db}", c)).toBe("The database and the database");
    expect(fill("{tech} serves", c)).toBe("nginx serves");
    expect(fill("a {tech} box", c)).toBe("a nginx box");
    // A label that is only the slot is a name, not a sentence: "A shared cache" read wrong.
    expect(fill("{db}", c)).toBe("the database");
  });
  it("throws on unknowns", () => {
    expect(() => fill("{nope}", ctx)).toThrow(/unknown slot/);
    expect(() => fill("{w:nope}", ctx)).toThrow(/unknown word/);
    expect(() => fill("{=zzz}", ctx)).toThrow(/unknown variable/);
  });
  it("leaves plain text alone", () => {
    expect(fill("no placeholders", {})).toBe("no placeholders");
  });
});

// golden-1 (2026-12-01): an SLO's 0.1% error budget rendered as "0%", and the on-screen
// consistency check rightly failed it.
describe("pct below 10%", () => {
  it("keeps one decimal so small shares never round to 0%", () => {
    expect(format(0.001, "pct")).toBe("0.1%");
    expect(format(0.025, "pct")).toBe("2.5%");
    expect(format(0.05, "pct")).toBe("5%");
    expect(format(0.999, "pct")).toBe("99.9%");
    expect(format(0.74, "pct")).toBe("74%");
  });
});

// golden-1 (2026-12-01): tls-handshake wrote {=full_total|ms} and got "unexpected character
// '|'", which three repair rounds never fixed. Errors must say exactly what to write.
describe("prescriptive errors for invented syntax", () => {
  it("names the formats and shows the unit as text", () => {
    expect(() => fill("takes {=full_total|ms}", { vars: { full_total: 40 } })).toThrow(/unknown format 'ms'.*int, k, 1dp, pct, raw.*\{=full_total\|int\} ms/);
  });
  it("explains that a bare expression field takes no format", () => {
    expect(() => evalExpr("full_total|ms", { full_total: 40 })).toThrow(/write just the expression, e\.g\. "full_total"/);
  });
});
