import axios from "axios";
import fs from "node:fs";
import path from "node:path";
import { env } from "../config/env";
import { throttledLinkedInCall } from "../middleware/rateLimiter";
import { ProfileApiError } from "../types/schema";
import { RawProfileData } from "./parser";

const VOYAGER_BASE = "https://www.linkedin.com/voyager/api";

function publicIdFromUrl(url: string): string {
  const match = url.match(/linkedin\.com\/in\/([^/?#]+)/i);
  if (!match) {
    throw new ProfileApiError("INVALID_URL", 400, "Could not extract a profile id from the URL.");
  }
  return match[1];
}

/**
 * Real Voyager auth headers, built as LinkedIn's own web client sends them.
 * li_at (session) + JSESSIONID (CSRF token, mirrored into x-li-lang/x-restli
 * headers) are both required - Voyager rejects requests missing the CSRF
 * header even with a valid session cookie.
 */
function buildVoyagerHeaders(): Record<string, string> {
  const csrfToken = `ajax:${Math.floor(Math.random() * 1e18)}`;
  return {
    cookie: `li_at=${env.linkedinLiAt}; JSESSIONID="${csrfToken}"`,
    "csrf-token": csrfToken,
    "x-restli-protocol-version": "2.0.0",
    accept: "application/vnd.linkedin.normalized+json+2.1",
    "user-agent":
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
  };
}

/**
 * Fetches a profile via LinkedIn's internal Voyager API. DISABLED BY DEFAULT
 * (env.liveMode gates the caller). See README "Reverse-engineering findings"
 * for the full writeup, but the short version: live network capture during
 * this project showed LinkedIn has migrated profile-page rendering to a
 * server-driven UI / RSC flight-stream response
 * (flagship-web/rsc-action/actions/server-request?sduiid=...profile.fetch...),
 * not the classic REST-shaped voyager/api/identity/profiles/{id}/profileView
 * endpoint this function targets. That endpoint may be deprecated, gated
 * behind a different client version, or simply no longer used by the current
 * web app. This function is kept as a documented best-effort implementation
 * of the classic approach (confirmed auth header shape against a live
 * request, see README) rather than a verified-working one - treat it as a
 * starting point to adapt, not a known-good client.
 */
async function fetchFromVoyager(profileUrl: string): Promise<RawProfileData> {
  const publicId = publicIdFromUrl(profileUrl);

  return throttledLinkedInCall(async () => {
    try {
      const response = await axios.get(
        `${VOYAGER_BASE}/identity/profiles/${publicId}/profileView`,
        { headers: buildVoyagerHeaders(), timeout: 10_000 },
      );
      return mapVoyagerResponse(response.data);
    } catch (err) {
      throw translateVoyagerError(err);
    }
  });
}

function translateVoyagerError(err: unknown): ProfileApiError {
  if (axios.isAxiosError(err)) {
    const status = err.response?.status;
    if (status === 401 || status === 403) {
      return new ProfileApiError(
        "SESSION_EXPIRED",
        401,
        "LinkedIn session has expired or was rejected. Refresh LINKEDIN_LI_AT in .env with a fresh li_at cookie value.",
      );
    }
    if (status === 404) {
      return new ProfileApiError("PROFILE_NOT_FOUND", 404, "No LinkedIn profile found at that URL.");
    }
    if (status === 429) {
      return new ProfileApiError(
        "RATE_LIMITED",
        429,
        "LinkedIn is rate-limiting this session. Wait before retrying.",
      );
    }
  }
  return new ProfileApiError("UPSTREAM_ERROR", 502, "Unexpected error contacting LinkedIn.");
}

/**
 * Maps Voyager's normalized response graph (entities keyed by URN, with a
 * top-level "elements"/"included" array) into our RawProfileData shape.
 * This mapping is necessarily approximate without a captured real response
 * to verify field paths against - treat as a documented starting point.
 */
function mapVoyagerResponse(data: any): RawProfileData {
  const profile = data?.included?.find((e: any) => e.$type?.includes("Profile")) ?? {};
  const positions = data?.included?.filter((e: any) => e.$type?.includes("Position")) ?? [];
  const education = data?.included?.filter((e: any) => e.$type?.includes("Education")) ?? [];
  const skills = data?.included?.filter((e: any) => e.$type?.includes("Skill")) ?? [];
  const certifications = data?.included?.filter((e: any) => e.$type?.includes("Certification")) ?? [];

  return {
    name: [profile.firstName, profile.lastName].filter(Boolean).join(" "),
    headline: profile.headline ?? null,
    location: profile.geoLocationName ?? null,
    about: profile.summary ?? null,
    profileImageUrl: profile.profilePicture?.displayImageReference?.rootUrl ?? null,
    experience: positions.map((p: any) => ({
      title: p.title ?? "",
      company: p.companyName ?? "",
      location: p.locationName ?? null,
      startDate: p.dateRange?.start ? formatVoyagerDate(p.dateRange.start) : null,
      endDate: p.dateRange?.end ? formatVoyagerDate(p.dateRange.end) : null,
      description: p.description ?? null,
    })),
    education: education.map((e: any) => ({
      school: e.schoolName ?? "",
      degree: e.degreeName ?? null,
      fieldOfStudy: e.fieldOfStudy ?? null,
      startDate: e.dateRange?.start ? formatVoyagerDate(e.dateRange.start) : null,
      endDate: e.dateRange?.end ? formatVoyagerDate(e.dateRange.end) : null,
    })),
    skills: skills.map((s: any) => s.name).filter(Boolean),
    certifications: certifications.map((c: any) => ({
      name: c.name ?? "",
      issuer: c.authority ?? null,
      issueDate: c.timePeriod?.start ? formatVoyagerDate(c.timePeriod.start) : null,
    })),
    languages: [],
  };
}

function formatVoyagerDate(d: { month?: number; year?: number }): string {
  if (!d.year) return "";
  return d.month ? `${d.year}-${String(d.month).padStart(2, "0")}` : String(d.year);
}

const FIXTURES_DIR = path.join(__dirname, "..", "..", "tests", "fixtures");

/**
 * Default data path: returns realistic fixture data keyed by public id, so
 * the API is fully runnable and testable without any live LinkedIn calls.
 */
function fetchFromFixture(profileUrl: string): RawProfileData {
  const publicId = publicIdFromUrl(profileUrl);
  const fixturePath = path.join(FIXTURES_DIR, `${publicId}.json`);

  if (!fs.existsSync(fixturePath)) {
    throw new ProfileApiError(
      "PROFILE_NOT_FOUND",
      404,
      `No fixture found for "${publicId}". LIVE_MODE is disabled, so only fixture profiles in backend/tests/fixtures are servable. See README for the list of demo profiles.`,
    );
  }

  return JSON.parse(fs.readFileSync(fixturePath, "utf-8"));
}

export async function fetchProfile(profileUrl: string): Promise<RawProfileData> {
  if (env.liveMode) {
    return fetchFromVoyager(profileUrl);
  }
  return fetchFromFixture(profileUrl);
}
