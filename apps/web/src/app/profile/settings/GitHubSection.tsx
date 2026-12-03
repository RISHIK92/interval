import type { GitHubConnection } from "../../../server/ports";
import { disconnectGitHubAction, refreshGitHubAction } from "../actions";

// P2-W12-S01 (§5H, ADR-0024): GitHub, a data connection for accounts. Interval's App
// reads repository names and dependency files, never code; it's installed (and
// revoked) on GitHub, repository by repository.
export function GitHubSection({
  offered,
  connection,
}: {
  offered: boolean;
  connection: GitHubConnection | null;
}) {
  const confirm = "disconnect-github";
  return (
    <>
      {!offered ? (
        <p className="text-ink-muted">
          Connecting GitHub isn&apos;t available yet.
        </p>
      ) : connection === null ? (
        <>
          <p className="text-ink-muted">
            Only names and dependency files, never your code. You choose the
            repositories on GitHub.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <a
              href="/api/github/connect"
              className="flex h-11 items-center rounded-full bg-ink px-5 text-[15px] font-semibold text-page"
            >
              Connect GitHub
            </a>
            <a
              href="/api/github/connect?link=1"
              className="text-[15px] font-semibold text-select"
            >
              Already installed? Link it
            </a>
          </div>
        </>
      ) : (
        <>
          <Status connection={connection} />
          {connection.installations.length === 0 ? (
            <p className="text-sm text-ink-muted">
              Interval isn&apos;t installed on any repository you can reach.
            </p>
          ) : null}
          <Repositories connection={connection} />
          <div className="flex flex-wrap gap-2.5">
            {connection.installations.map((i) => (
              <a
                key={i.installationId}
                href={
                  i.accountType === "User"
                    ? `https://github.com/settings/installations/${i.installationId}`
                    : `https://github.com/organizations/${i.accountLogin}/settings/installations/${i.installationId}`
                }
                target="_blank"
                rel="noopener noreferrer"
                className="flex h-11 items-center rounded-full border-[1.5px] border-hairline-strong px-5 text-[15px] font-semibold"
              >
                Choose repositories
                {connection.installations.length === 1
                  ? null
                  : i.accountType === "User"
                    ? " on your account"
                    : ` on ${i.accountLogin}`}
              </a>
            ))}
            <button
              type="button"
              popoverTarget={confirm}
              className="h-11 cursor-pointer rounded-full border-[1.5px] border-hairline px-5 text-[15px] font-semibold text-wrong"
            >
              Disconnect
            </button>
          </div>
          <div
            id={confirm}
            popover="auto"
            role="alertdialog"
            aria-labelledby={`${confirm}-title`}
            className="m-auto w-[min(22rem,calc(100vw-2rem))] rounded-2xl border border-hairline bg-page p-5 text-ink shadow-card backdrop:bg-black/40"
          >
            <p id={`${confirm}-title`} className="font-semibold">
              Disconnect GitHub?
            </p>
            <p className="mt-1 text-sm text-ink-muted">
              What Interval read from your repositories is deleted. To revoke
              its access too,{" "}
              <a
                href="https://github.com/settings/installations"
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-select"
              >
                uninstall Interval on GitHub
              </a>
              .
            </p>
            <div className="mt-4 flex flex-col gap-2">
              <form action={disconnectGitHubAction}>
                <button
                  type="submit"
                  className="w-full cursor-pointer rounded-full border border-wrong px-5 py-3 font-semibold"
                >
                  Disconnect GitHub
                </button>
              </form>
              <button
                type="button"
                autoFocus
                popoverTarget={confirm}
                popoverTargetAction="hide"
                className="w-full cursor-pointer rounded-full bg-ink px-5 py-3 font-semibold text-page"
              >
                Keep it
              </button>
            </div>
          </div>
        </>
      )}
    </>
  );
}

const ago = (minutes: number) =>
  minutes < 60
    ? `${String(minutes)} min ago`
    : minutes < 48 * 60
      ? `${String(Math.round(minutes / 60))} h ago`
      : `${String(Math.round(minutes / 1440))} days ago`;

// Who is connected, when the worker last read, and Refresh (P2-W12-S02).
function Status({ connection }: { connection: GitHubConnection }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2.5">
      <span className="flex items-center gap-1.5 rounded-full bg-go/15 px-3 py-1.5 text-sm font-semibold text-go-text">
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          className="size-4"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="m5 12.5 4.5 4.5L19 7.5" />
        </svg>
        Connected as @{connection.login}
      </span>
      {connection.syncedMinutesAgo === null ? (
        <span role="status" className="text-sm text-ink-muted">
          Reading your repositories…
        </span>
      ) : (
        <form
          action={refreshGitHubAction}
          className="flex items-center gap-3.5"
        >
          <span className="text-sm text-ink-muted">
            Read {ago(Math.max(1, connection.syncedMinutesAgo))}
          </span>
          <button
            type="submit"
            className="h-11 cursor-pointer px-1 text-[15px] font-semibold text-select"
          >
            Refresh
          </button>
        </form>
      )}
    </div>
  );
}

// P2-W12-S02: what the worker last read from the user's repositories; P2-W12-S04: what
// their dependencies map to.
function Repositories({ connection }: { connection: GitHubConnection }) {
  if (connection.syncedMinutesAgo === null) return null;
  if (connection.repositories.length === 0)
    return (
      <p className="text-sm text-ink-muted">No repositories to read yet.</p>
    );
  return (
    <ul
      aria-label="Your repositories"
      className="divide-y divide-hairline rounded-2xl border border-hairline"
    >
      {connection.repositories.map((r) => (
        <li key={r.fullName} className="flex flex-col gap-1 px-4 py-3.5">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="font-mono text-sm font-semibold break-all">
              {r.fullName}
            </span>
            <span className="text-[13px] text-ink-muted tabular-nums">
              {r.languages.slice(0, 3).join(", ")}
              {r.languages.length > 0 ? " · " : ""}
              {r.dependencies} dependencies
            </span>
          </div>
          {r.technologies.length === 0 ? null : (
            <span className="text-sm leading-[1.45] text-ink-soft">
              Uses {r.technologies.join(", ")}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}
