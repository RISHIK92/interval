import { z } from "zod";

// DB-5: events go to Firehose when deployed (both modes) and to a file in development.
const events = z.discriminatedUnion("EVENTS_TRANSPORT", [
  z.object({
    EVENTS_TRANSPORT: z.literal("file"),
    // Absolute; scripts/with-env.sh resolves the .env value against the repo root.
    EVENTS_DIR: z.string().min(1),
  }),
  z.object({
    EVENTS_TRANSPORT: z.literal("firehose"),
    EVENTS_STREAM: z.string().min(1),
    AWS_REGION: z.string().min(1),
  }),
]);

// ADR-0014: BullMQ on Valkey (local, VM) or SQS (full AWS), one queue per message.
const queue = z.discriminatedUnion("QUEUE_TRANSPORT", [
  z.object({ QUEUE_TRANSPORT: z.literal("bullmq") }),
  z.object({
    QUEUE_TRANSPORT: z.literal("sqs"),
    SQS_QUEUE_URL_PREFIX: z.url({ protocol: /^https$/ }),
    AWS_REGION: z.string().min(1),
  }),
]);

// Q-P1-33: auth email is logged in development. Owner, 2026-12-04: the m6 site sends it
// through any SMTP server (smtps://, or smtp:// that must upgrade with STARTTLS), as no AWS means no SES.
const mail = z.discriminatedUnion("MAIL_TRANSPORT", [
  z.object({ MAIL_TRANSPORT: z.literal("log") }),
  z.object({
    MAIL_TRANSPORT: z.literal("smtp"),
    SMTP_URL: z.url({ protocol: /^smtps?$/ }),
    // An address, alone or as `Name <address>`: a bad sender fails at start, not at
    // the first (unawaited) reset mail.
    MAIL_FROM: z
      .string()
      .regex(/^(?:[^<>]*<[^\s@<>]+@[^\s@<>]+>|[^\s@<>]+@[^\s@<>]+)$/),
  }),
]);

const schema = z
  .object({
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    NODE_ENV: z.enum(["development", "test", "production"]),
    // Better Auth (ADR-0004): signs session cookies; at least 32 random characters.
    BETTER_AUTH_SECRET: z.string().min(32),
    // The public origin, e.g. https://interval.example.com.
    BETTER_AUTH_URL: z.url({ protocol: /^https?$/ }),
    // P3-W13-S07: our proxies in front of the app, each adding to X-Forwarded-For
    // (server/clientIp.ts): 1 on the VM (Caddy), 2 on AWS (CloudFront, the ALB).
    TRUSTED_PROXIES: z.coerce.number().int().min(0).max(5).default(0),
    // ADR-0014: Valkey in every mode; BullMQ's queues, and leaderboards (P3-W14-S01).
    VALKEY_URL: z.url({ protocol: /^rediss?$/ }),
  })
  .and(events)
  .and(queue)
  .and(mail)
  .refine(
    // Logged mail carries reset links, so only a local site may use it.
    (e) =>
      e.MAIL_TRANSPORT !== "log" ||
      ["localhost", "127.0.0.1"].includes(new URL(e.BETTER_AUTH_URL).hostname),
    {
      path: ["MAIL_TRANSPORT"],
      message: "log is only allowed when BETTER_AUTH_URL is a local site",
    },
  );

export type Env = z.infer<typeof schema>;

export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = schema.safeParse(source);
  if (!result.success) {
    // Names and reasons only: values can be secrets.
    const problems = result.error.issues.map(
      (issue) => `${issue.path.join(".")}: ${issue.message}`,
    );
    throw new Error(`Invalid environment:\n  ${problems.join("\n  ")}`);
  }
  return result.data;
}

let cached: Env | undefined;

// Parsed on first use, not at import: `next build` imports route modules without a runtime env.
export function env(): Env {
  cached ??= parseEnv(process.env);
  return cached;
}

// DB-6, ADR-0011: private files (PDF books, P2-W11-S01) in S3, or SeaweedFS on a local
// machine or the VM (S3_ENDPOINT). Parsed on first use of the file store, so the rest
// of the app runs without it. Credentials come from the SDK's usual chain: the task
// role on AWS, AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY elsewhere.
const files = z.object({
  PRIVATE_CONTENT_BUCKET: z.string().min(3),
  AWS_REGION: z.string().min(1),
  S3_ENDPOINT: z.url({ protocol: /^https?$/ }).optional(),
});

export type FilesEnv = z.infer<typeof files>;

export function parseFilesEnv(
  source: Record<string, string | undefined>,
): FilesEnv {
  const result = files.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues.map(
      (issue) => `${issue.path.join(".")}: ${issue.message}`,
    );
    throw new Error(
      `Invalid file storage environment:\n  ${problems.join("\n  ")}`,
    );
  }
  return result.data;
}

let cachedFiles: FilesEnv | undefined;

export function filesEnv(): FilesEnv {
  cachedFiles ??= parseFilesEnv(process.env);
  return cachedFiles;
}

// CACHE-4, P4.5-W26-S02 (owner, 2026-11-12): the public media bucket, which the web only
// reads (drafted scene timelines, for review). As the worker's media_files(): a VM's own
// SeaweedFS (MEDIA_S3_ENDPOINT) even when its private files are in S3; unset in AWS.
const media = z.object({
  MEDIA_BUCKET: z.string().min(3),
  AWS_REGION: z.string().min(1),
  MEDIA_S3_ENDPOINT: z.url({ protocol: /^https?$/ }).optional(),
});

export type MediaEnv = z.infer<typeof media>;

export function parseMediaEnv(
  source: Record<string, string | undefined>,
): MediaEnv {
  const result = media.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues.map(
      (issue) => `${issue.path.join(".")}: ${issue.message}`,
    );
    throw new Error(
      `Invalid media bucket environment:\n  ${problems.join("\n  ")}`,
    );
  }
  return result.data;
}

let cachedMedia: MediaEnv | undefined;

export function mediaEnv(): MediaEnv {
  cachedMedia ??= parseMediaEnv(process.env);
  return cachedMedia;
}

// P2-W12-S01 (§5H, ADR-0024): Interval's GitHub App, for connecting GitHub from Profile.
// Optional: with none of it set, connecting isn't offered; some but not all is a
// mistake. The App's id and private key are the worker's (S02).
const github = z.object({
  GITHUB_APP_SLUG: z.string().regex(/^[A-Za-z0-9-]{1,100}$/),
  GITHUB_APP_CLIENT_ID: z.string().regex(/^[A-Za-z0-9_.-]{1,100}$/),
  GITHUB_APP_CLIENT_SECRET: z.string().min(20),
});

export type GitHubEnv = z.infer<typeof github>;

export function parseGitHubEnv(
  source: Record<string, string | undefined>,
): GitHubEnv | null {
  const keys = Object.keys(github.shape) as (keyof GitHubEnv)[];
  if (keys.every((key) => !source[key])) return null;
  // A deployment's generated placeholder (mixed case) until the owner registers the
  // App: not offered, rather than a Connect that leads to GitHub's 404. Real slugs are
  // lower case.
  const slug = source["GITHUB_APP_SLUG"];
  if (slug !== undefined && /[A-Z]/.test(slug)) return null;
  const result = github.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues.map(
      (issue) => `${issue.path.join(".")}: ${issue.message}`,
    );
    throw new Error(
      `Invalid GitHub App environment:\n  ${problems.join("\n  ")}`,
    );
  }
  return result.data;
}

let cachedGitHub: GitHubEnv | null | undefined;

export function githubEnv(): GitHubEnv | null {
  if (cachedGitHub === undefined) cachedGitHub = parseGitHubEnv(process.env);
  return cachedGitHub;
}

// P3-W15-S02 (ADR-0033): the secret match tickets are signed with, shared with the game
// server. Optional: without it, live games aren't offered (the ticket route says so).
const game = z.object({ GAME_TICKET_SECRET: z.string().min(32) });

export type GameEnv = z.infer<typeof game>;

export function parseGameEnv(
  source: Record<string, string | undefined>,
): GameEnv | null {
  if (!source["GAME_TICKET_SECRET"]) return null;
  const result = game.safeParse(source);
  if (!result.success)
    throw new Error(
      "Invalid GAME_TICKET_SECRET: it must be at least 32 characters",
    );
  return result.data;
}

let cachedGame: GameEnv | null | undefined;

export function gameEnv(): GameEnv | null {
  if (cachedGame === undefined) cachedGame = parseGameEnv(process.env);
  return cachedGame;
}

// P5-W32 (Q-P5-12): ranked battle windows run in the deployment's region's time
// (one region), an IANA zone; UTC when unset.
export function windowTimeZone(
  source: Record<string, string | undefined> = process.env,
): string {
  // Empty (as .env.example leaves it) is unset.
  const zone = source["BATTLE_WINDOW_TIME_ZONE"] || "UTC";
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
  } catch (error) {
    throw new Error(`Invalid BATTLE_WINDOW_TIME_ZONE: ${zone}`, {
      cause: error,
    });
  }
  return zone;
}

// P3-W17-S05b (§7, Q-P3-18): web push's public VAPID key (base64url, the uncompressed
// 65-byte P-256 point), handed to browsers that subscribe. Not set: push isn't offered.
// The worker holds the private key.
const push = z.object({
  VAPID_PUBLIC_KEY: z.string().regex(/^B[A-Za-z0-9_-]{86}$/),
});
export type PushEnv = z.infer<typeof push>;

export function parsePushEnv(
  source: Record<string, string | undefined>,
): PushEnv | null {
  const key = source["VAPID_PUBLIC_KEY"];
  if (!key) return null;
  // A deployment's generated placeholder (48 letters and digits) until the owner runs
  // `pnpm push:keys`: not offered. A real key is 87 characters.
  if (/^[A-Za-z0-9]{48}$/.test(key)) return null;
  const result = push.safeParse(source);
  if (!result.success)
    throw new Error(
      "Invalid VAPID_PUBLIC_KEY: it must be a base64url uncompressed P-256 key",
    );
  return result.data;
}

let cachedPush: PushEnv | null | undefined;

export function pushEnv(): PushEnv | null {
  if (cachedPush === undefined) cachedPush = parsePushEnv(process.env);
  return cachedPush;
}
