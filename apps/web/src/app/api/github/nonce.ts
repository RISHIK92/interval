// P2-W12-S01: the nonce that ties GitHub's callback to the connect this browser began.
// Only the GitHub routes read it, for 10 minutes.
export const NONCE_COOKIE = "iv_github";

export const nonceCookie = (secure: boolean) => ({
  httpOnly: true,
  sameSite: "lax" as const,
  secure,
  path: "/api/github",
  maxAge: 10 * 60,
});

// Owner, 2026-12-04: where GitHub's answer goes back to. Only onboarding's GitHub step
// sets it; without it, Profile. Same life as the nonce.
export const RETURN_COOKIE = "iv_github_return";
export const FROM_ONBOARDING = "onboarding";
