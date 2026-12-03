import type { AgentDevice } from "../../../server/ports";
import { revokeAgentDeviceAction } from "../actions";
import { AddDevice } from "./AddDevice";

const when = (date: Date) =>
  date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

// P3-W17-S04 (§7, C-09, Q-P3-28): the agent hook's devices, in Settings' Agent hook row
// (owner, 2026-12-03). A device sends only "started" and "finished", never prompts or
// code.
export function AgentHookCard({
  devices,
  canAdd,
}: {
  devices: AgentDevice[];
  // ADR-0036: on a plan without the agent hook, devices can be revoked, not added.
  canAdd: boolean;
}) {
  return (
    <>
      {devices.length === 0 ? null : (
        <ul className="flex flex-col gap-2">
          {devices.map((d) => (
            <li
              key={d.id}
              className="flex items-center justify-between gap-3 rounded-2xl border border-hairline px-4 py-3"
            >
              <span>
                <span className="font-semibold">{d.name}</span>
                <span className="block text-sm text-ink-muted">
                  {d.lastUsedAt === null
                    ? "Not used yet"
                    : `Last used ${when(d.lastUsedAt)}`}
                </span>
              </span>
              <form action={revokeAgentDeviceAction}>
                <input type="hidden" name="device" value={d.id} />
                <button
                  type="submit"
                  aria-label={`Revoke ${d.name}`}
                  className="cursor-pointer rounded-full border border-hairline px-4 py-1.5 text-sm font-semibold"
                >
                  Revoke
                </button>
              </form>
            </li>
          ))}
        </ul>
      )}
      {canAdd ? <AddDevice /> : null}
      <p className="flex items-center gap-2 text-[13px] text-ink-muted">
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          className="size-4 shrink-0"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <rect x="5" y="11" width="14" height="10" rx="2" />
          <path d="M8 11V8a4 4 0 0 1 8 0v3" />
        </svg>
        Only &ldquo;started&rdquo; and &ldquo;finished&rdquo; are sent: never
        prompts or code.
      </p>
    </>
  );
}
