import type { ProfileResponse } from "@interval/api-client";
import type { LearnerState } from "@interval/db";
import { profileAppAccount } from "../../../server/app-account";
import {
  entitlements,
  follows,
  githubAccounts,
  githubApp,
  leagues,
  playerCountries,
  playerUniversities,
  progress,
} from "../../../server/container";
import { countryName } from "../../../server/countries";
import { TIER_NAMES } from "../../../server/leagues";
import { GOAL_TEXT, TOPIC_NAMES } from "../../../server/choice-names";
import { LEAGUES_AND_RANKED_SHOWN } from "../../competitive";

export const dynamic = "force-dynamic";

// Every answer depends on the session, so none is stored by a cache.
const NO_STORE = { "Cache-Control": "no-store" };

// Owner, 2026-12-03: the app's Profile, read from the same ports as the web's Profile
// (app/profile/page.tsx). A read only: a browser sends no Origin on a same-origin GET,
// and another site can't read the answer (no CORS), so the session alone decides.
// Onboarding and the username are on the web for now; a 409 says which is due.
export async function GET(request: Request): Promise<Response> {
  const account = await profileAppAccount(request, { changes: false });
  if (account instanceof Response) return account;
  const { actor, chosen, me } = account;
  const [concepts, country, university, following, followers, leagued, github] =
    await Promise.all([
      progress().concepts(actor.userId),
      playerCountries().get(actor.userId),
      playerUniversities().get(actor.userId),
      follows().following(actor.userId),
      follows().followers(actor.userId),
      // ADR-0045: the league on a plan with leagues; none while leagues are hidden
      // (ADR-0063, PROPOSED), as the web's Profile header.
      LEAGUES_AND_RANKED_SHOWN
        ? entitlements().can(actor.userId, "play.league")
        : Promise.resolve(false),
      // P2-W12-S01 (§5H, ADR-0024): only where connecting GitHub is offered.
      githubApp() === null
        ? Promise.resolve(null)
        : githubAccounts().get(actor.userId),
    ]);
  const tier = leagued ? await leagues().tier(actor.userId) : null;
  const all = concepts.flatMap((group) => group.concepts);
  const counted = (state: LearnerState) =>
    all.filter((concept) => concept.state === state).length;
  const body: ProfileResponse = {
    firstName: chosen.firstName,
    displayName: chosen.name,
    username: me.username,
    league: tier === null ? null : TIER_NAMES[tier],
    country:
      country.country === null
        ? null
        : { code: country.country, name: countryName(country.country) },
    university:
      university.university === null
        ? null
        : { name: university.university.name },
    goals: chosen.goals.map((goal) => ({
      id: goal,
      text: GOAL_TEXT[goal][0],
      topic: GOAL_TEXT[goal][2],
    })),
    stats: {
      mastered: counted("mastered"),
      practiced: counted("practiced"),
      explored: counted("explored"),
      // A card come due, or a concept FSRS has marked due for review.
      due: all.filter(
        (concept) => concept.due || concept.state === "due_for_review",
      ).length,
    },
    topics: concepts.map((group) => ({
      topic: group.topic,
      name: TOPIC_NAMES[group.topic],
      mastered: group.concepts.filter((concept) => concept.state === "mastered")
        .length,
      total: group.concepts.length,
      concepts: group.concepts,
    })),
    following: following.length,
    followers: followers.length,
    level: chosen.level,
    topicsChosen: chosen.topics.map((id) => ({ id, name: TOPIC_NAMES[id] })),
    github:
      github === null
        ? null
        : { login: github.login, repositories: github.repositories.length },
  };
  return Response.json(body, { headers: NO_STORE });
}
