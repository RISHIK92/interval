import { type ProfileNameBody, ProfileResponse } from "@interval/api-client";
import { api, got } from "./api";

// Owner, 2026-12-03: Profile's reading, as the web's Profile shows it. A 409 (conflict)
// means onboarding or the username is still to do, on the web.
export const readProfile = async () =>
  got(await api("/api/profile", { method: "GET" }), ProfileResponse, "profile");

// The display name, with onboarding's limits (the server checks them): a 400 is a name
// it won't take.
export async function saveName(
  firstName: string,
): Promise<"saved" | "name" | "failed"> {
  const response = await api("/api/profile/name", {
    method: "PUT",
    body: { firstName } satisfies ProfileNameBody,
  });
  if (response.ok) return "saved";
  if (response.status === 400) return "name";
  console.warn("name: not saved", response.status);
  return "failed";
}
