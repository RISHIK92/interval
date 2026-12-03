import { fireEvent, screen } from "@testing-library/react-native";
import { renderRouter } from "expo-router/testing-library";

// P4-W19-S01 (§4.1, Q-P4-01): the five areas as tabs, Profile from the avatar.
// ADR-0064: Reels in Library's place.
test("the five areas are tabs, in order", async () => {
  await renderRouter("./app", { initialUrl: "/" });
  // The owner's order (2026-12-02).
  const order = ["Home", "Explore", "Reels", "Play", "Paths"];
  for (const tab of order)
    expect(await screen.findAllByText(tab)).not.toHaveLength(0);
  order.forEach((name, i) => {
    expect(
      screen.getByLabelText(`${name}, tab, ${String(i + 1)} of 5`),
    ).toBeOnTheScreen();
  });
  // P4-W20-S01: Home is the feed (here with no network).
  expect(await screen.findByText(/Couldn't load your feed/)).toBeOnTheScreen();
});

test("the avatar opens Profile", async () => {
  await renderRouter("./app", { initialUrl: "/" });
  await fireEvent.press(await screen.findByLabelText("Profile"));
  // Here with no network (its tests: profile.test.tsx).
  expect(
    await screen.findByText("Couldn't load your profile."),
  ).toBeOnTheScreen();
});

test("/explore opens its own area", async () => {
  await renderRouter("./app", { initialUrl: "/explore" });
  expect(
    await screen.findByText("Arrives in a later phase."),
  ).toBeOnTheScreen();
});

// Owner, 2026-12-03: Library opens on Saved (its tests: library.test.tsx; its Audio
// tab's: listen.test.tsx).
test("/library opens on Saved", async () => {
  await renderRouter("./app", { initialUrl: "/library" });
  expect(
    await screen.findByRole("tab", { name: "Saved", selected: true }),
  ).toBeOnTheScreen();
});

// ADR-0064: with its tab gone to Reels, Library opens from a row on Profile.
test("Profile opens Library", async () => {
  await renderRouter("./app", { initialUrl: "/profile" });
  await fireEvent.press(await screen.findByRole("link", { name: "Library" }));
  expect(
    await screen.findByText("Couldn't load your library."),
  ).toBeOnTheScreen();
  expect(screen.getByRole("tab", { name: "Saved" })).toBeSelected();
});

// P4-W21-S01: Play is filled (its tests: play.test.tsx); here, its tab opens it.
test("/play opens Play", async () => {
  await renderRouter("./app", { initialUrl: "/play" });
  expect(await screen.findByText("Couldn't load Play.")).toBeOnTheScreen();
});
