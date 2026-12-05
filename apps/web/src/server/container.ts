import { FirehoseClient } from "@aws-sdk/client-firehose";
import { S3Client } from "@aws-sdk/client-s3";
import { SQSClient } from "@aws-sdk/client-sqs";
import type { DB } from "@interval/db";
import { Redis } from "ioredis";
import type { Kysely } from "kysely";
import { env, filesEnv, githubEnv, mediaEnv } from "../env";
import {
  type Auth,
  accounts as betterAuthAccounts,
  createAuth,
  guestSessions as betterAuthGuests,
  sessionReader as betterAuthSessions,
} from "./adapters/better-auth";
import {
  createDb,
  kyselyEntitlements,
  kyselyFeedReader,
  kyselyInviteCodes,
  kyselyPing,
} from "./adapters/kysely";
import { bullmqQueue } from "./adapters/bullmq-queue";
import { kyselyAdminReview } from "./adapters/kysely-admin-review";
import { kyselyAdminSources } from "./adapters/kysely-admin-sources";
import { kyselyRanking } from "./adapters/kysely-ranking";
import { kyselyFeedback } from "./adapters/kysely-feedback";
import { kyselyLibrary } from "./adapters/kysely-library";
import { kyselyAsks } from "./adapters/kysely-asks";
import { kyselyExplore } from "./adapters/kysely-explore";
import { kyselyOutboundLinks } from "./adapters/kysely-outbound";
import { kyselyAdminPaths } from "./adapters/kysely-admin-paths";
import { kyselyAdminQuestions } from "./adapters/kysely-admin-questions";
import { kyselyAdminDaily } from "./adapters/kysely-admin-daily";
import { kyselyGuestLimits } from "./adapters/kysely-guest-limits";
import { kyselyAdminFairPlay } from "./adapters/kysely-admin-fair-play";
import { kyselyBattleCode } from "./adapters/kysely-battle-code";
import { kyselyBattleSnapshots } from "./adapters/kysely-battle-snapshots";
import { kyselyHldJudgements } from "./adapters/kysely-hld-judgements";
import { kyselyHldMatches } from "./adapters/kysely-hld-matches";
import { kyselyHldTournaments } from "./adapters/kysely-hld-tournaments";
import { kyselyHldWindows } from "./adapters/kysely-hld-windows";
import type { TournamentDeps } from "./hld-tournaments";
import { type HldDeps, startHldMatch } from "./hld-matches";
import { kyselyHldPracticeDesigns } from "./adapters/kysely-hld-practice-designs";
import { kyselyLldPractice } from "./adapters/kysely-lld-practice";
import { kyselyAdminExplainers } from "./adapters/kysely-admin-explainers";
import { kyselyAdminScenes } from "./adapters/kysely-admin-scenes";
import { kyselyListening } from "./adapters/kysely-listening";
import { kyselyPushSettings } from "./adapters/kysely-push-settings";
import { kyselyAdminPronunciations } from "./adapters/kysely-admin-pronunciations";
import { kyselyAdminTts } from "./adapters/kysely-admin-tts";
import { kyselyAdminTechnologies } from "./adapters/kysely-admin-technologies";
import { kyselyAdminUniversities } from "./adapters/kysely-admin-universities";
import { kyselyBooks } from "./adapters/kysely-books";
import { fetchGitHub } from "./adapters/fetch-github";
import { kyselyGitHub } from "./adapters/kysely-github";
import { kyselyNotes } from "./adapters/kysely-notes";
import { kyselyPaths } from "./adapters/kysely-paths";
import { kyselyPlayerCountries } from "./adapters/kysely-player-countries";
import { kyselyPlayerUniversities } from "./adapters/kysely-player-universities";
import { kyselyMatches } from "./adapters/kysely-matches";
import { kyselyProblemStore } from "./adapters/kysely-problems";
import { kyselyRatings } from "./adapters/kysely-ratings";
import { kyselyAgentHook } from "./adapters/kysely-agent-hook";
import { kyselyDevicePushTokens } from "./adapters/kysely-device-push-tokens";
import { kyselyPushSubscriptions } from "./adapters/kysely-push-subscriptions";
import { valkeyChallenges } from "./adapters/valkey-challenges";
import { valkeyPracticeSessions } from "./adapters/valkey-practice-sessions";
import { valkeyRateLimits } from "./adapters/valkey-rate-limits";
import { valkeySoloLocks } from "./adapters/valkey-solo-locks";
import { valkeyMatchHandoff } from "./adapters/valkey-match-handoff";
import {
  casualBattlePrefix,
  casualHldPrefix,
  queuePrefix,
  valkeyMatchmaking,
} from "./adapters/valkey-matchmaking";
import { kyselyBattleBoards } from "./adapters/kysely-battle-boards";
import {
  kyselyAdminDisputes,
  kyselyBattleResults,
} from "./adapters/kysely-battle-results";
import { kyselyBattleQuestions } from "./adapters/kysely-battle-questions";
import { kyselyBattleWindows } from "./adapters/kysely-battle-windows";
import { randomProblem, startBattle, startPracticeSession } from "./battles";
import { startLiveMatch, startReplayMatch } from "./live";
import { kyselyLeagues } from "./adapters/kysely-leagues";
import { kyselyFollows, kyselyUsernames } from "./adapters/kysely-people";
import { kyselyQuizzes } from "./adapters/kysely-quizzes";
import { kyselyProgress } from "./adapters/kysely-progress";
import { kyselyReels } from "./adapters/kysely-reels";
import { kyselyPreferences } from "./adapters/kysely-preferences";
import { fileSink } from "./adapters/file-sink";
import { firehoseSink } from "./adapters/firehose-sink";
import { logMailer } from "./adapters/log-mailer";
import { smtpMailer } from "./adapters/smtp-mailer";
import { s3Files } from "./adapters/s3-files";
import { sqsQueue } from "./adapters/sqs-queue";
import { valkeyLeaderboards } from "./adapters/valkey-leaderboards";
import { createEmitter, type Emitter } from "./events";
import { log } from "./log";
import type {
  AgentHook,
  DevicePushTokens,
  PushSubscriptions,
  RateLimits,
  SoloLocks,
  Challenges,
  GameMode,
  LiveMatch,
  AdminDaily,
  AdminDisputes,
  AdminFairPlay,
  BattleBoards,
  BattleQuestions,
  BattleCode,
  BattleResults,
  BattleSnapshots,
  BattleWindows,
  BattleMode,
  AdminExplainers,
  AdminScenes,
  Listening,
  PushSettings,
  AdminPronunciations,
  AdminTts,
  AdminTechnologies,
  AdminUniversities,
  Books,
  FileStore,
  GitHub,
  GitHubAccounts,
  Accounts,
  AdminPaths,
  AdminReview,
  AdminQuestions,
  AdminSources,
  RankingInspection,
  DatabasePing,
  Entitlements,
  Feedback,
  FeedReader,
  GuestLimits,
  GuestSessions,
  HldJudgements,
  HldMatches,
  HldTournaments,
  HldWindows,
  HldPracticeDesigns,
  LldPractice,
  InviteCodes,
  JobQueue,
  Leaderboards,
  Leagues,
  Library,
  Mailer,
  Asks,
  Explore,
  OutboundLinks,
  PreferencesStore,
  Notes,
  Paths,
  PlayerCountries,
  PlayerUniversities,
  Follows,
  Matches,
  ProblemStore,
  Matchmaking,
  PlayerRatings,
  Usernames,
  Progress,
  Quizzes,
  Reels,
  SessionReader,
} from "./ports";

// Composition root (ADR-0012): the only place that picks adapters. Lazy, because
// `next build` imports route modules without a runtime environment.
let database: Kysely<DB> | undefined;
let authInstance: Auth | undefined;

function db(): Kysely<DB> {
  database ??= createDb(env().DATABASE_URL);
  return database;
}

// Q-P1-33: logged locally; SMTP on the m6 site (owner, 2026-12-04).
function mailer(): Mailer {
  const e = env();
  return e.MAIL_TRANSPORT === "smtp"
    ? smtpMailer(e.SMTP_URL, e.MAIL_FROM)
    : logMailer();
}

export function auth(): Auth {
  authInstance ??= createAuth({
    db: db(),
    secret: env().BETTER_AUTH_SECRET,
    baseURL: env().BETTER_AUTH_URL,
    mailer: mailer(),
  });
  return authInstance;
}

export function preferences(): PreferencesStore {
  return kyselyPreferences(db());
}

export function feedback(): Feedback {
  return kyselyFeedback(db());
}

export function library(): Library {
  return kyselyLibrary(db());
}

// ADR-0046: Explore, and its Ask questions and answers.
export function explore(): Explore {
  return kyselyExplore(db());
}

export function asks(): Asks {
  return kyselyAsks(db());
}

export function outboundLinks(): OutboundLinks {
  return kyselyOutboundLinks(db());
}

export function progress(): Progress {
  return kyselyProgress(db());
}

// ADR-0064: Reels' catalogue, views and answers.
export function reels(): Reels {
  return kyselyReels(db());
}

export function notes(): Notes {
  return kyselyNotes(db());
}

export function adminPaths(): AdminPaths {
  return kyselyAdminPaths(db());
}

export function paths(): Paths {
  return kyselyPaths(db());
}

export function quizzes(): Quizzes {
  return kyselyQuizzes(db());
}

export function adminQuestions(): AdminQuestions {
  return kyselyAdminQuestions(db());
}

// P3-W13-S05 (ADR-0031): the daily challenge's sets, reviewed by the owner.
export function adminDaily(): AdminDaily {
  return kyselyAdminDaily(db());
}

// P3-W18-S02 (§6.9): fair-play flags, reviewed by the owner.
export function adminFairPlay(): AdminFairPlay {
  return kyselyAdminFairPlay(db());
}

// P4-W22-S03 (TTS-1): the TTS blind test's voices and the owner's picks.
export function adminTts(): AdminTts {
  return kyselyAdminTts(db());
}

// P4-W22-S02 (TTS-2): the pronunciation dictionary's terms, added by the owner.
export function adminPronunciations(): AdminPronunciations {
  return kyselyAdminPronunciations(db());
}

// P4-W22-S01 (§5G, ADR-0038): explainer scripts, reviewed by the owner before voicing.
export function adminExplainers(): AdminExplainers {
  return kyselyAdminExplainers(db());
}

// P4-W24-S01 (Q-P4-13): opt-in pushes and their hour.
export function pushSettings(): PushSettings {
  return kyselyPushSettings(db());
}

// P4-W23-S01 (§5G, §5I): the audio queue and saved positions.
export function listening(): Listening {
  return kyselyListening(db());
}

// P2-W12-S03 (PER-4): suggested technologies, reviewed by the owner.
export function adminTechnologies(): AdminTechnologies {
  return kyselyAdminTechnologies(db());
}

// P3-W14-S03 (ADR-0032): typed universities, tidied by the owner.
export function adminUniversities(): AdminUniversities {
  return kyselyAdminUniversities(db());
}

export function adminSources(): AdminSources {
  return kyselyAdminSources(db());
}

export function rankingInspection(): RankingInspection {
  return kyselyRanking(db());
}

export function adminReview(): AdminReview {
  return kyselyAdminReview(db());
}

export function feedReader(): FeedReader {
  return kyselyFeedReader(db());
}

export function databasePing(): DatabasePing {
  return kyselyPing(db());
}

export function entitlements(): Entitlements {
  return kyselyEntitlements(db());
}

export function inviteCodes(): InviteCodes {
  return kyselyInviteCodes(db());
}

export function guestLimits(): GuestLimits {
  return kyselyGuestLimits(db(), env().BETTER_AUTH_SECRET);
}

export function guestSessions(): GuestSessions {
  return betterAuthGuests(auth());
}

export function sessionReader(): SessionReader {
  return betterAuthSessions(auth());
}

export function accounts(): Accounts {
  return betterAuthAccounts(auth(), db());
}

// One emitter per process, so its buffer batches events across requests (DB-5) and the
// SIGTERM flush sees them all. Kept on globalThis because Next may load this module more
// than once (proxy, instrumentation and app bundles).
const EMITTER = Symbol.for("interval.events");
const processGlobals = globalThis as { [EMITTER]?: Emitter };

export function events(): Emitter {
  let emitter = processGlobals[EMITTER];
  if (emitter === undefined) {
    const config = env();
    emitter = createEmitter(
      config.EVENTS_TRANSPORT === "firehose"
        ? firehoseSink(
            new FirehoseClient({ region: config.AWS_REGION }),
            config.EVENTS_STREAM,
          )
        : fileSink(config.EVENTS_DIR),
    );
    processGlobals[EMITTER] = emitter;
  }
  return emitter;
}

let queue: JobQueue | undefined;

// ADR-0014: one connection per process, reused by every enqueue.
export function jobQueue(): JobQueue {
  if (queue === undefined) {
    const config = env();
    queue =
      config.QUEUE_TRANSPORT === "bullmq"
        ? bullmqQueue(config.VALKEY_URL)
        : sqsQueue(
            new SQSClient({ region: config.AWS_REGION }),
            config.SQS_QUEUE_URL_PREFIX,
          );
  }
  return queue;
}

let valkey: Redis | undefined;

// P3-W14-S01 (CACHE-3): boards on Valkey in every mode (ADR-0014). A Valkey that's
// down fails a command in about a second rather than holding a game's finish.
function valkeyClient(): Redis {
  if (valkey === undefined) {
    valkey = new Redis(env().VALKEY_URL, {
      maxRetriesPerRequest: 1,
      commandTimeout: 1_000,
    });
    // Each failed command is logged where it fails; this keeps ioredis's own
    // connection errors in the structured log rather than bare on the console.
    valkey.on("error", (error: Error) => {
      log.warn("valkey connection error", { error });
    });
  }
  return valkey;
}

export function leaderboards(): Leaderboards {
  return valkeyLeaderboards(db(), valkeyClient());
}

// P3-W16-S02 (MATCH-3): the live 1v1 queue; a pair gets a match on its game server.
export function matchmaking(mode: GameMode): Matchmaking {
  return valkeyMatchmaking(
    valkeyClient(),
    async (players) => {
      const match = await startLiveMatch(
        matches(),
        valkeyMatchHandoff(valkeyClient()),
        players,
        mode,
      );
      return match.id;
    },
    Date.now,
    queuePrefix(mode),
  );
}

// P4-W19-S04a (Q-P4-03): phones' push tokens.
export function devicePushTokens(): DevicePushTokens {
  return kyselyDevicePushTokens(db());
}

// P3-W17-S05b (§7): browsers subscribed to the agent hook's notifications.
export function pushSubscriptions(): PushSubscriptions {
  return kyselyPushSubscriptions(db());
}

// Fixed-window call limits (P3-W17-S04: the agent hook's per device).
export function rateLimits(): RateLimits {
  return valkeyRateLimits(valkeyClient());
}

// P3-W17-S04 (§7): the agent hook's devices, tasks and saved place.
export function agentHook(): AgentHook {
  return kyselyAgentHook(db());
}

// P3-W17-S03 (Q-P3-16): friend challenge links and presence.
export function challenges(): Challenges {
  return valkeyChallenges(valkeyClient());
}

// P3-W17-S03 (Q-P3-16): a friend challenge's private, unrated match, handed over.
export function privateMatch(
  players: string[],
  mode: GameMode,
): Promise<LiveMatch> {
  return startLiveMatch(
    matches(),
    valkeyMatchHandoff(valkeyClient()),
    players,
    mode,
    { unrated: true },
  );
}

// P3-W17-S01, S02 (C-01): with no person to play, a ghost else a bot, handed over.
export function replayMatch(
  userId: string,
  mode: GameMode,
): Promise<LiveMatch | null> {
  return startReplayMatch(
    matches(),
    valkeyMatchHandoff(valkeyClient()),
    userId,
    mode,
  );
}

export function playerRatings(): PlayerRatings {
  return kyselyRatings(db());
}

// ADR-0045: weekly leagues, as the worker keeps them.
export function leagues(): Leagues {
  return kyselyLeagues(db());
}

// P3-W14-S02 (§6.7, Q-P3-08).
export function playerCountries(): PlayerCountries {
  return kyselyPlayerCountries(db());
}

// P3-W14-S03 (§6.7, ADR-0032).
export function playerUniversities(): PlayerUniversities {
  return kyselyPlayerUniversities(db());
}

// P3-W14-S05 (§6.7, Q-P3-11).
export function usernames(): Usernames {
  return kyselyUsernames(db());
}

export function follows(): Follows {
  return kyselyFollows(db());
}

// P3-W15-S02 (ADR-0033): live matches, for match tickets.
export function matches(): Matches {
  return kyselyMatches(db());
}

// P5-W32 (Q-P5-19): what an LLD battle is made from, and the casual queue's 1v1s on a
// random problem, banded by 1v1 battle rating (rated since ADR-0065).
export function battleDeps(): Parameters<typeof startBattle>[0] {
  return {
    store: problems(),
    files: files(),
    matches: matches(),
    handoff: valkeyMatchHandoff(valkeyClient()),
  };
}

export function casualBattles(battleMode: BattleMode): Matchmaking {
  return valkeyMatchmaking(
    valkeyClient(),
    async (players) =>
      startBattle(
        battleDeps(),
        0,
        await randomProblem(problems(), battleMode),
        players,
        // ADR-0065 (owner, 2026-12-01): casual battles are rated, by accuracy.
        { unrated: false, battleMode },
      ),
    Date.now,
    casualBattlePrefix(battleMode),
  );
}

// P5-W32 (Q-P5-19): one solo game of each kind at a time per player, each holding a game
// server actor for its length. Each solo's claim holds its match, so one that ended
// early frees it (claimSolo).
export function soloLocks(): SoloLocks {
  return valkeySoloLocks(valkeyClient());
}

// ADR-0048 (Q-WD-28): LLD practice code and bests, and what a practice session is made
// from: a battle's handoff, the player's open session, and the start's rate limit.
export function lldPractice(): LldPractice {
  return kyselyLldPractice(db());
}

export function practiceDeps(): Parameters<typeof startPracticeSession>[0] {
  return {
    ...battleDeps(),
    sessions: valkeyPracticeSessions(valkeyClient()),
    limits: rateLimits(),
  };
}

// P5-W33 (§6.2, Q-P5-13): interviewer questions in AI-mode battles.
export function battleQuestions(): BattleQuestions {
  return kyselyBattleQuestions(db());
}

// P5-W35 (§6.5, Q-P5-22): a battle's results page, and disputes for the owner.
export function battleResults(): BattleResults {
  return kyselyBattleResults(db());
}

export function adminDisputes(): AdminDisputes {
  return kyselyAdminDisputes(db());
}

// P5-W33 (§6.7, Q-P5-20): this season's battle boards.
export function battleBoards(): BattleBoards {
  return kyselyBattleBoards(db());
}

// P5-W32 (§6.6, MATCH-7): ranked battle windows.
export function battleWindows(): BattleWindows {
  return kyselyBattleWindows(db());
}

// Q-WD-17: battle players' autosaved code, per language.
export function battleCode(): BattleCode {
  return kyselyBattleCode(db());
}

// P5-W31-S04b (§6.9, Q-P5-17): battle players' code snapshots, for fair-play review.
export function battleSnapshots(): BattleSnapshots {
  return kyselyBattleSnapshots(db());
}

// P6-W41 (CANVAS-6, Q-P6-05): HLD judgements, appeals and calibration grades.
export function hldJudgements(): HldJudgements {
  return kyselyHldJudgements(db());
}

// P6-W42 (Q-P6-06, ADR-0043): HLD matches, and what moving one on needs.
export function hldMatches(): HldMatches {
  return kyselyHldMatches(db());
}
// P6-W43 (Q-P6-07): HLD tournaments.
export function hldTournaments(): HldTournaments {
  return kyselyHldTournaments(db());
}
export function tournamentDeps(): TournamentDeps {
  return { ...hldDeps(), tournaments: hldTournaments() };
}
export function hldWindows(): HldWindows {
  return kyselyHldWindows(db());
}
export function hldDeps(): HldDeps {
  return {
    matches: hldMatches(),
    judgements: hldJudgements(),
    queue: jobQueue(),
    now: () => new Date(),
    random: Math.random,
  };
}
// The casual HLD queue (MATCH-7): 1v1s, banded by HLD 1v1 rating, apart from LLD's;
// rated by accuracy (ADR-0065, owner, 2026-12-01).
export function casualHld(battleMode: BattleMode): Matchmaking {
  return valkeyMatchmaking(
    valkeyClient(),
    async (players) =>
      startHldMatch(hldDeps(), players, battleMode, {
        unrated: false,
        windowAt: null,
      }),
    Date.now,
    casualHldPrefix(battleMode),
  );
}

// P6-W39 (ADR-0042 PROPOSED, Q-P6-03): practice designs, autosaved from the canvas.
export function hldPracticeDesigns(): HldPracticeDesigns {
  return kyselyHldPracticeDesigns(db());
}

// P5-W31-S01, S03: LLD battle problems as loaded, for the battle page.
export function problems(): ProblemStore {
  return kyselyProblemStore(db());
}

// P2-W12-S01 (§5H, ADR-0024): Interval's GitHub App; null when it isn't configured,
// and connecting GitHub isn't offered.
export function githubApp(): {
  slug: string;
  clientId: string;
  // This deployment's callback, named on every trip to GitHub's authorize page: left out,
  // GitHub uses the App's first callback URL, which may be another deployment's.
  callbackUrl: string;
  secureCookies: boolean; // as the visit cookie: the public origin is https
  github: GitHub;
} | null {
  const app = githubEnv();
  if (app === null) return null;
  return {
    slug: app.GITHUB_APP_SLUG,
    clientId: app.GITHUB_APP_CLIENT_ID,
    callbackUrl: new URL(
      "/api/github/callback",
      env().BETTER_AUTH_URL,
    ).toString(),
    secureCookies: new URL(env().BETTER_AUTH_URL).protocol === "https:",
    github: fetchGitHub({
      clientId: app.GITHUB_APP_CLIENT_ID,
      clientSecret: app.GITHUB_APP_CLIENT_SECRET,
    }),
  };
}

export function githubAccounts(): GitHubAccounts {
  return kyselyGitHub(db());
}

// P2-W11-S01: private PDF books.
export function books(): Books {
  return kyselyBooks(db());
}

let mediaStore: FileStore | undefined;

// P4.5-W26-S02: the public media bucket, read for timeline review only; parsed on first
// use, so nothing else needs MEDIA_BUCKET.
export function mediaFiles(): FileStore {
  if (mediaStore === undefined) {
    const config = mediaEnv();
    mediaStore = s3Files(
      new S3Client({
        region: config.AWS_REGION,
        ...(config.MEDIA_S3_ENDPOINT === undefined
          ? {}
          : { endpoint: config.MEDIA_S3_ENDPOINT, forcePathStyle: true }),
      }),
      config.MEDIA_BUCKET,
    );
  }
  return mediaStore;
}

// P4.5-W26-S02 (AI-1, Q-P4.5-03): drafted scene timelines.
export function adminScenes(): AdminScenes {
  return kyselyAdminScenes(db());
}

let fileStore: FileStore | undefined;

// DB-6, ADR-0011: one client per process; SeaweedFS (S3_ENDPOINT) needs path-style URLs.
export function files(): FileStore {
  if (fileStore === undefined) {
    const config = filesEnv();
    fileStore = s3Files(
      new S3Client({
        region: config.AWS_REGION,
        ...(config.S3_ENDPOINT === undefined
          ? {}
          : { endpoint: config.S3_ENDPOINT, forcePathStyle: true }),
      }),
      config.PRIVATE_CONTENT_BUCKET,
    );
  }
  return fileStore;
}
