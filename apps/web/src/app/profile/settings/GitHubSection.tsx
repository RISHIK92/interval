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
    <section
      id="github"
      aria-label="GitHub"
      className="flex scroll-mt-6 flex-col gap-3"
    >
      <h3 className="text-section">GitHub</h3>
      {!offered ? (
        <p className="text-ink-muted">
          Connecting GitHub isn&apos;t available yet.
        </p>
      ) : connection === null ? (
        <>
          <p className="text-ink-muted">
            Interval reads your repositories&apos; names and dependency files to
            pick what fits your stack, never your code. You choose the
            repositories on GitHub.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <a
              href="/api/github/connect"
              className="rounded-full bg-ink px-5 py-2.5 font-semibold text-page"
            >
              Connect GitHub
            </a>
            <a
              href="/api/github/connect?link=1"
              className="text-sm font-semibold text-select"
            >
              Already installed? Link it
            </a>
          </div>
        </>
      ) : (
        <>
          <p className="font-semibold">Connected as @{connection.login}</p>
          {connection.installations.length === 0 ? (
            <p className="text-sm text-ink-muted">
              Interval isn&apos;t installed on any repository you can reach.
            </p>
          ) : (
            <ul className="flex flex-col gap-1 text-sm">
              {connection.installations.map((i) => (
                <li key={i.installationId}>
                  <span className="text-ink-muted">
                    {i.accountType === "User"
                      ? "On your account"
                      : `On ${i.accountLogin}`}
                  </span>{" "}
                  ·{" "}
                  <a
                    href={
                      i.accountType === "User"
                        ? `https://github.com/settings/installations/${i.installationId}`
                        : `https://github.com/organizations/${i.accountLogin}/settings/installations/${i.installationId}`
                    }
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-select"
                  >
                    Choose repositories
                  </a>
                </li>
              ))}
            </ul>
          )}
          <Repositories connection={connection} />
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              popoverTarget={confirm}
              className="cursor-pointer rounded-full border border-hairline px-4 py-2 text-sm font-semibold"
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
    </section>
  );
}

// P2-W12-S02: what the worker last read from the user's repositories.
function Repositories({ connection }: { connection: GitHubConnection }) {
  if (connection.syncedMinutesAgo === null)
    return (
      <p role="status" className="text-sm text-ink-muted">
        Reading your repositories…
      </p>
    );
  const minutes = Math.max(1, connection.syncedMinutesAgo);
  const ago =
    minutes < 60
      ? `${String(minutes)} min ago`
      : minutes < 48 * 60
        ? `${String(Math.round(minutes / 60))} h ago`
        : `${String(Math.round(minutes / 1440))} days ago`;
  return (
    <div className="flex flex-col gap-2">
      <h4 className="text-sm font-semibold">Your repositories</h4>
      {connection.repositories.length === 0 ? (
        <p className="text-sm text-ink-muted">No repositories to read yet.</p>
      ) : (
        <ul className="flex flex-col gap-1 text-sm">
          {connection.repositories.map((r) => (
            <li key={r.fullName}>
              <span className="font-semibold">{r.fullName}</span>
              <span className="text-ink-muted">
                {" "}
                · {r.languages.slice(0, 3).join(", ")}
                {r.languages.length > 0 ? " · " : ""}
                {r.dependencies} dependencies
              </span>
              {r.technologies.length === 0 ? null : (
                <span className="block text-ink-muted">
                  Uses {r.technologies.join(", ")}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      <form action={refreshGitHubAction} className="flex items-center gap-3">
        <span className="text-xs text-ink-muted">Read {ago}</span>
        <button
          type="submit"
          className="cursor-pointer text-sm font-semibold text-select"
        >
          Refresh
        </button>
      </form>
    </div>
  );
}
