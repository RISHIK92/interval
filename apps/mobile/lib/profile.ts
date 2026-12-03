import { ProfileResponse } from "@interval/api-client";
import { api, got } from "./api";

// Owner, 2026-12-03: Profile's reading, as the web's Profile shows it. A 409 (conflict)
// means onboarding or the username is still to do, on the web.
export const readProfile = async () =>
  got(await api("/api/profile", { method: "GET" }), ProfileResponse, "profile");
