import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";
import { TabBar } from "./TabBar";

const competitive = vi.hoisted(() => ({ shown: true }));
vi.mock("./competitive", () => ({
  get LEAGUES_AND_RANKED_SHOWN() {
    return competitive.shown;
  },
}));
afterEach(() => {
  competitive.shown = true;
});

// The design's five tabs (owner, 2026-10-26; reordered 2026-12-02): Home, Explore (ADR-0046),
// Reels (ADR-0064, in Library's place on phones), Play and Paths; Library stays wide only.
test.each(["home", "explore", "library", "paths", "play", "reels"] as const)(
  "on %s, the tabs, that one current",
  (current) => {
    const html = renderToStaticMarkup(
      <TabBar current={current} firstName={null} />,
    );
    for (const name of [
      "Home",
      "Explore",
      "Paths",
      "Play",
      "Reels",
      "Library",
    ]) {
      expect(html).toContain(name);
    }
    expect(html).toMatch(/<nav[^>]*aria-label="Main"/);
    expect(html).toMatch(/<a[^>]*href="\/"[^>]*>/);
    expect(html).toMatch(/<a[^>]*href="\/explore"[^>]*>/);
    expect(html).toMatch(/<a[^>]*href="\/library"[^>]*>/);
    expect(html).toMatch(/<a[^>]*href="\/paths"[^>]*>/);
    expect(html).toMatch(/<a[^>]*href="\/play"[^>]*>/);
    expect(html).toMatch(/<a[^>]*href="\/reels"[^>]*>/);
    const currentHref = {
      home: "/",
      explore: "/explore",
      library: "/library",
      paths: "/paths",
      play: "/play",
      reels: "/reels",
    }[current];
    expect(html).toMatch(
      new RegExp(
        `<a[^>]*href="${currentHref}"[^>]*aria-current="page"|<a[^>]*aria-current="page"[^>]*href="${currentHref}"`,
      ),
    );
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
  },
);

// P2-W10-S03: Paths works now; P3-W13-S01: Play too; ADR-0046: Explore too; ADR-0045:
// Leagues too, so nothing is disabled.
test("Leagues is a link, current on its page", () => {
  const html = renderToStaticMarkup(<TabBar current="home" firstName={null} />);
  expect(html).not.toContain("aria-disabled");
  expect(html).not.toContain("Coming later");
  const leagues = renderToStaticMarkup(
    <TabBar current="leagues" firstName={null} />,
  );
  expect(leagues).toMatch(
    /<a(?=[^>]*href="\/leagues")(?=[^>]*aria-current="page")[^>]*>/,
  );
  expect(leagues.match(/aria-current="page"/g)).toHaveLength(1);
});

// ADR-0019: on wide screens the bar is the design's sidebar, with the wordmark,
// Leagues (web only; ADR-0045: phones reach it from Play) and the profile at the
// bottom; phones keep five tabs.
test("Leagues, the wordmark and the profile show only in the wide sidebar", () => {
  const html = renderToStaticMarkup(<TabBar current="home" firstName={null} />);
  // Hidden on phones, shown in the sidebar: the class has both.
  const wide = String.raw`class="(?=[^"]*\bhidden\b)(?=[^"]*lg:flex)[^"]*"`;
  // Anchored on the Leagues link itself: its icon, its name.
  expect(html).toMatch(
    new RegExp(
      `<a(?=[^>]*href="/leagues")[^>]*${wide}[^>]*><svg[^]*?</svg>Leagues<`,
    ),
  );
  expect(html).toMatch(new RegExp(`<span[^>]*${wide}[^>]*>.*?Interval`));
  expect(html).toMatch(
    new RegExp(
      `<a(?=[^>]*href="/profile")[^>]*${wide}[^>]*>.*?Profile and settings`,
    ),
  );
  // Home, Explore, Reels, Play, Leagues, Paths, Library and the profile are the only links.
  expect(html.match(/<a /g)).toHaveLength(8);
});

// The web design marks the profile row on Profile, and no tab on a page that is none.
test("on Profile, the profile row is current; elsewhere maybe nothing is", () => {
  const profile = renderToStaticMarkup(
    <TabBar current="profile" firstName="ada" />,
  );
  expect(profile).toMatch(
    /<a(?=[^>]*href="\/profile")(?=[^>]*aria-current="page")[^>]*>/,
  );
  expect(profile.match(/aria-current="page"/g)).toHaveLength(1);
  const none = renderToStaticMarkup(<TabBar current={null} firstName="ada" />);
  expect(none).not.toContain("aria-current");
});

// The design's profile row: the first name's initial and the name (owner, 2026-10-26).
test("the sidebar's profile shows the initial and first name, or a glyph", () => {
  const named = renderToStaticMarkup(<TabBar current="home" firstName="ada" />);
  expect(named).toMatch(
    /href="\/profile"[^>]*>.*?<span[^>]*aria-hidden="true"[^>]*>A<\/span>.*?ada.*?Profile and settings/,
  );
  const unnamed = renderToStaticMarkup(
    <TabBar current="home" firstName={null} />,
  );
  expect(unnamed).toMatch(/href="\/profile"[^>]*><svg/);
});

test("a page without the phone tab bar keeps the sidebar on wide screens only", () => {
  const nav = (phone?: boolean) =>
    /<nav[^>]*class="([^"]*)"/.exec(
      renderToStaticMarkup(
        <TabBar
          current="play"
          firstName={null}
          {...(phone === undefined ? {} : { phone })}
        />,
      ),
    )?.[1] ?? "";
  expect(nav(false).split(" ")).toEqual(
    expect.arrayContaining(["hidden", "lg:flex"]),
  );
  expect(nav().split(" ")).toContain("flex");
  expect(nav().split(" ")).not.toContain("hidden");
});

// Owner (2026-12-01, ADR-0063): leagues hidden; the switch brings the tab back.
test("with leagues hidden, there is no Leagues tab", () => {
  competitive.shown = false;
  const html = renderToStaticMarkup(<TabBar current="home" firstName={null} />);
  expect(html).not.toContain('href="/leagues"');
  expect(html).not.toContain("Leagues");
});

// ADR-0064 (owner, 2026-12-01): on phones Reels replaces Library in the tab bar; wide
// screens' sidebar has both.
test("Reels is a tab everywhere; Library only in the wide sidebar", () => {
  const html = renderToStaticMarkup(<TabBar current="home" firstName={null} />);
  const classOf = (href: string) =>
    new RegExp(`<a(?=[^>]*href="${href}")[^>]*class="([^"]*)"`).exec(
      html,
    )?.[1] ?? "";
  expect(classOf("/library").split(" ")).toEqual(
    expect.arrayContaining(["hidden", "lg:flex"]),
  );
  expect(classOf("/reels").split(" ")).not.toContain("hidden");
  expect(html).toMatch(/<a(?=[^>]*href="\/reels")[^>]*><svg[^]*?<\/svg>Reels</);
  // Phones: Home, Explore, Reels, Play and Paths; Library and Leagues are wide only.
  const phoneTabs = [...html.matchAll(/<a[^>]*class="([^"]*)"[^>]*>/g)].filter(
    (m) => !(m[1] ?? "").split(" ").includes("hidden"),
  );
  expect(phoneTabs).toHaveLength(5);
});

// Owner, 2026-12-02: Home, Explore, Reels, Play, Paths, Library (Leagues, when shown,
// beside Play), then the profile.
test("the tabs come in the owner's order", () => {
  const html = renderToStaticMarkup(<TabBar current="home" firstName={null} />);
  const hrefs = [...html.matchAll(/<a[^>]*href="([^"]*)"/g)].map((m) => m[1]);
  expect(hrefs).toEqual([
    "/",
    "/explore",
    "/reels",
    "/play",
    "/leagues",
    "/paths",
    "/library",
    "/profile",
  ]);
});
