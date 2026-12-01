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

// The design's five tabs (owner, 2026-10-26): Home, Explore (ADR-0046), Paths, Play and
// Library work; the rest come with their phases and show as disabled meanwhile
// (overrides Q-P1-42's "hidden").
test.each(["home", "explore", "library", "paths", "play"] as const)(
  "on %s, five tabs, that one current",
  (current) => {
    const html = renderToStaticMarkup(
      <TabBar current={current} firstName={null} />,
    );
    for (const name of ["Home", "Explore", "Paths", "Play", "Library"]) {
      expect(html).toContain(name);
    }
    expect(html).toMatch(/<nav[^>]*aria-label="Main"/);
    expect(html).toMatch(/<a[^>]*href="\/"[^>]*>/);
    expect(html).toMatch(/<a[^>]*href="\/explore"[^>]*>/);
    expect(html).toMatch(/<a[^>]*href="\/library"[^>]*>/);
    expect(html).toMatch(/<a[^>]*href="\/paths"[^>]*>/);
    expect(html).toMatch(/<a[^>]*href="\/play"[^>]*>/);
    const currentHref = {
      home: "/",
      explore: "/explore",
      library: "/library",
      paths: "/paths",
      play: "/play",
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
  // Home, Explore, Paths, Play, Leagues, Library and the profile are the only links.
  expect(html.match(/<a /g)).toHaveLength(7);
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
