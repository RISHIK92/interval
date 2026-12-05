// Onboarding's GitHub step (owner, 2026-12-04): after the account, before the goals,
// and skippable. §5H, ADR-0024: Interval reads repository metadata and dependency
// names, never code. Connecting leaves for GitHub and comes back here.

// A contribution graph that lights up in waves; decorative. 7 days by 18 weeks, each
// square's level fixed by its place so the server and browser agree.
const WEEKS = 18;
const level = (week: number, day: number) =>
  (week * 7 + day * 3 + week * day) % 5;
const SHADES = [
  "bg-track",
  "bg-(--databases-top)",
  "bg-(--databases-left)",
  "bg-(--databases-right)",
  "bg-go",
];
// The same shades, shown on a dark graph while Connect is pointed at: a preview of it lit.
const PREVIEW = [
  "",
  "connecting:bg-(--databases-top)",
  "connecting:bg-(--databases-left)",
  "connecting:bg-(--databases-right)",
  "connecting:bg-go",
];

function Graph({ lit }: { lit: boolean }) {
  return (
    <div
      aria-hidden="true"
      className="grid grid-flow-col grid-rows-7 gap-[3px] lg:gap-1"
    >
      {Array.from({ length: WEEKS * 7 }, (_, i) => {
        const week = Math.floor(i / 7);
        const day = i % 7;
        return (
          <span
            key={i}
            style={{
              animationDelay: `${String(week * 90 + day * 30)}ms`,
              // Lights sweep in week by week.
              transitionDelay: `${String(week * 25)}ms`,
            }}
            className={`size-2.5 rounded-[3px] lg:size-3.5 lg:rounded-[4px] ${lit ? (SHADES[level(week, day)] ?? "bg-track") : `bg-track ${PREVIEW[level(week, day)] ?? ""}`} motion-safe:transition-colors motion-safe:duration-300 motion-safe:animate-grid-wave`}
          />
        );
      })}
    </div>
  );
}

const MARK = (
  <svg
    aria-hidden="true"
    viewBox="0 0 24 24"
    className="size-5 motion-safe:transition-transform motion-safe:duration-300 motion-safe:connecting:scale-125 motion-safe:connecting:-rotate-12"
    fill="currentColor"
  >
    <path d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.11.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.71 1.26 3.37.96.1-.75.4-1.26.73-1.55-2.56-.29-5.25-1.28-5.25-5.69 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.84 1.19 3.1 0 4.42-2.7 5.39-5.27 5.68.41.36.78 1.06.78 2.14v3.17c0 .31.21.68.8.56A11.5 11.5 0 0 0 12 .5Z" />
  </svg>
);

// Squares rising up the page while Connect is pointed at, as on the skip card. Always
// there but unseen and paused, so pointing at Connect needs no script. Places and
// timings fixed so the server and browser agree; hidden with reduced motion.
const LIGHTS = Array.from({ length: 24 }, (_, i) => ({
  left: (i * 41 + 7) % 100,
  delay: (i * 157) % 1800,
  size: 10 + ((i * 7) % 4) * 5,
  shade: SHADES[1 + (i % 4)],
}));

function Lights() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden opacity-0 transition-opacity duration-300 motion-reduce:hidden connecting:opacity-100"
    >
      {LIGHTS.map((l, i) => (
        <span
          key={i}
          className={`absolute top-full rounded-[4px] ${l.shade ?? ""} [animation-play-state:paused] motion-safe:animate-rise connecting:[animation-play-state:running]`}
          style={{
            left: `${String(l.left)}%`,
            width: l.size,
            height: l.size,
            animationDelay: `${String(l.delay)}ms`,
          }}
        />
      ))}
    </div>
  );
}

export function GitHubStep({
  connected,
  failed,
}: {
  // installed: Interval is on at least one repository; without, nothing can be read.
  connected: {
    login: string;
    installed: boolean;
    repositories: string[];
  } | null;
  failed: boolean;
}) {
  return (
    <div className="flex flex-col items-center gap-6 lg:gap-8">
      <Lights />
      <div className="w-full max-w-[720px] overflow-hidden rounded-[28px] border-2 border-hairline bg-card p-5 motion-safe:transition-[transform,border-color,box-shadow] motion-safe:duration-300 lg:p-8 connecting:border-go connecting:shadow-[0_8px_0_var(--go)] motion-safe:connecting:-translate-y-1">
        <div className="flex justify-center overflow-hidden">
          <Graph lit={connected !== null} />
        </div>
        <div className="mt-6 flex flex-col items-center gap-4 text-center lg:mt-8">
          {connected === null || !connected.installed ? (
            <>
              {connected === null ? null : (
                <p className="text-ink-soft">
                  Signed in as @{connected.login}, but Interval isn&apos;t on
                  any of your repositories yet.
                </p>
              )}
              <a
                href="/api/github/connect?from=onboarding"
                data-connect=""
                className="inline-flex h-14 items-center gap-2.5 rounded-full border border-[color:light-dark(transparent,var(--hairline-strong))] bg-[color:light-dark(var(--ink),#000)] px-7 text-[17px] font-bold text-[color:light-dark(var(--page),#fff)] motion-safe:transition-transform motion-safe:hover:-translate-y-0.5"
              >
                {MARK}
                {connected === null ? "Connect GitHub" : "Choose repositories"}
              </a>
              {failed ? (
                <p role="alert" className="text-wrong">
                  GitHub didn&apos;t connect. Try again, or skip for now.
                </p>
              ) : null}
            </>
          ) : (
            <>
              <p
                className="inline-flex -rotate-2 items-center gap-2 rounded-2xl bg-go/15 px-4 py-2 text-lg font-extrabold text-go-text motion-safe:animate-play-pop"
                style={{ boxShadow: "0 5px 0 var(--go)" }}
              >
                {MARK}
                Connected as @{connected.login}
              </p>
              {connected.repositories.length === 0 ? (
                <p className="text-ink-soft">
                  Reading your repositories. Your feed follows them soon.
                </p>
              ) : (
                <ul className="flex flex-wrap justify-center gap-2">
                  {connected.repositories.slice(0, 6).map((name) => (
                    <li
                      key={name}
                      className="rounded-xl bg-well px-3 py-1.5 font-mono text-sm font-semibold text-ink-soft"
                    >
                      {name}
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
      </div>
      <ul
        aria-label="What Interval reads"
        className="flex flex-wrap justify-center gap-2 text-sm font-semibold"
      >
        <li className="rounded-full bg-go/15 px-3 py-1 text-go-text">
          <span aria-hidden="true">✓ </span>Repository names
        </li>
        <li className="rounded-full bg-go/15 px-3 py-1 text-go-text">
          <span aria-hidden="true">✓ </span>Dependencies
        </li>
        <li className="rounded-full bg-well px-3 py-1 text-ink-soft">
          <span aria-hidden="true">✕ </span>Never your code
        </li>
      </ul>
    </div>
  );
}
