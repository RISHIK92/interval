import type { Metadata } from "next";
import { INNER_PAGE_TITLE, Page } from "../../ui/Page";
import Link from "next/link";
import { Challenge, loadChallenge } from "./Challenge";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false } };

// P3-W17-S03 (Q-P3-16; owner, 2026-11-03): challenge a friend, as a page. A direct
// visit, a shared link and the made link's redirect land here; from Play it opens as a
// card over the page instead (@modal/(.)challenge; owner, 2026-12-03).
export default async function ChallengePage(props: {
  searchParams: Promise<{ t?: string | string[] }>;
}) {
  const { firstName, sprint, token } = await loadChallenge(props.searchParams);
  return (
    <Page
      phoneTabBar={false}
      tab="play"
      firstName={firstName}
      className="flex flex-col gap-6 lg:max-w-[42rem]"
    >
      <Challenge
        heading={<h1 className={INNER_PAGE_TITLE}>Challenge a friend</h1>}
        sprint={sprint}
        token={token}
      />
      {/* The sidebar's Play does this on wide screens. */}
      <Link
        href="/play"
        className="font-semibold underline underline-offset-2 lg:hidden"
      >
        Back to Play
      </Link>
    </Page>
  );
}
