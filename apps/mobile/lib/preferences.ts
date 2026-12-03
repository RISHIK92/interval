import {
  type PreferencesBody,
  PreferencesProblem,
  PreferencesResponse,
} from "@interval/api-client";
import { api, got, type Got } from "./api";

// Owner, 2026-12-03: Profile's Preferences, as the web's: goals, topics and level (PER-1,
// the explicit choices), what was inferred from feedback, and the hidden sources.
export const readPreferences = async () =>
  got(
    await api("/api/preferences", { method: "GET" }),
    PreferencesResponse,
    "preferences",
  );

// A 400 names what's missing, as the web's form says it; anything else is got's (a 409:
// onboarding still to do).
export async function savePreferences(
  body: PreferencesBody,
): Promise<
  | Got<PreferencesResponse>
  | { status: "missing"; missing: PreferencesProblem["missing"] }
> {
  const response = await api("/api/preferences", { method: "PUT", body });
  if (response.status !== 400)
    return got(response, PreferencesResponse, "preferences");
  // A body that wasn't the shape at all gets a 400 with nothing in it.
  const problem = PreferencesProblem.safeParse(
    await response.json().catch(() => null),
  );
  if (!problem.success) {
    console.warn("preferences: not one", problem.error.message);
    return { status: "failed" };
  }
  return { status: "missing", missing: problem.data.missing };
}

// §5A: "view, edit, or reset anything inferred"; the explicit choices stay.
export async function resetInferred(): Promise<boolean> {
  const response = await api("/api/preferences/reset-inferred", {
    method: "POST",
  });
  if (!response.ok) console.warn("preferences: not reset", response.status);
  return response.ok;
}

export async function showSourceAgain(sourceId: string): Promise<boolean> {
  const response = await api("/api/preferences/unhide", {
    method: "POST",
    body: { sourceId },
  });
  if (!response.ok) console.warn("source: not shown again", response.status);
  return response.ok;
}
