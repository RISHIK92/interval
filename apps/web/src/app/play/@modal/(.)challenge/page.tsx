import { Modal } from "../../../ui/Modal";
import { Challenge, loadChallenge } from "../../challenge/Challenge";

export const dynamic = "force-dynamic";

// Owner, 2026-12-03: "Challenge a friend" from Play opens as a card over it, with the
// page's guards (P3-W17-S03); the made link's redirect is intercepted again, so it
// shows in the card too.
export default async function ChallengeModal(props: {
  searchParams: Promise<{ t?: string | string[] }>;
}) {
  const { sprint, token } = await loadChallenge(props.searchParams);
  return (
    <Modal labelledBy="challenge-title">
      <Challenge
        heading={
          <h2 id="challenge-title" className="pr-12 text-display">
            Challenge a friend
          </h2>
        }
        sprint={sprint}
        token={token}
      />
    </Modal>
  );
}
