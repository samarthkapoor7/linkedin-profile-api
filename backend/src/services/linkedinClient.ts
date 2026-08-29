import axios from "axios";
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
 * Auth headers as LinkedIn's own web client sends them. li_at (session) and
 * a csrf-token matching JSESSIONID are both required - Voyager rejects
 * requests missing the CSRF header even with a valid session cookie.
 */
function buildVoyagerHeaders(publicId: string): Record<string, string> {
  const csrfToken = `ajax:${Math.floor(Math.random() * 1e18)}`;
  return {
    cookie: `li_at=${env.linkedinLiAt}; JSESSIONID="${csrfToken}"`,
    "csrf-token": csrfToken,
    "x-restli-protocol-version": "2.0.0",
    accept: "application/vnd.linkedin.normalized+json+2.1",
    "user-agent":
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    referer: `https://www.linkedin.com/in/${publicId}/`,
  };
}

export async function fetchProfile(profileUrl: string): Promise<RawProfileData> {
  const publicId = publicIdFromUrl(profileUrl);

  return throttledLinkedInCall(async () => {
    try {
      const response = await axios.get(`${VOYAGER_BASE}/identity/dash/profiles`, {
        headers: buildVoyagerHeaders(publicId),
        params: {
          q: "memberIdentity",
          memberIdentity: publicId,
          decorationId: "com.linkedin.voyager.dash.deco.identity.profile.FullProfileWithEntities-101",
        },
        timeout: 10_000,
        maxRedirects: 0,
      });
      return mapVoyagerResponse(response.data);
    } catch (err) {
      throw translateVoyagerError(err);
    }
  });
}

function translateVoyagerError(err: unknown): ProfileApiError {
  if (axios.isAxiosError(err)) {
    const status = err.response?.status;
    if (status === 401 || status === 403 || status === 302) {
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
 * Extracts a plain string from a Voyager field that may be either a flat
 * string or a { text, attributes } rich-text object.
 */
function profileImageOf(profile: any): string | null {
  return (
    profile.profilePicture?.displayImageReference?.vectorImage?.rootUrl ??
    profile.profilePicture?.displayImageReference?.rootUrl ??
    profile.profilePicture?.rootUrl ??
    null
  );
}

const HTML_ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
};

function decodeHtmlEntities(text: string): string {
  return text.replace(/&(amp|lt|gt|quot|#39);/g, (m) => HTML_ENTITIES[m] ?? m);
}

function textOf(value: any): string | null {
  const raw = typeof value === "string" ? value : value?.text;
  return typeof raw === "string" ? decodeHtmlEntities(raw) : null;
}

/**
 * The "included" array mixes real entities (Position, Education, ...) with
 * collection-wrapper objects (paging/grouping) whose $type also matches a
 * loose substring filter. Wrappers carry $recipeTypes and no real fields,
 * so excluding anything with $recipeTypes keeps only the actual entities.
 */
function entitiesOfType(included: any[], typeSubstring: string): any[] {
  return included.filter((e) => e.$type?.includes(typeSubstring) && !e.$recipeTypes);
}

function mapVoyagerResponse(data: any): RawProfileData {
  const included = data?.included ?? [];
  const profile = included.find((e: any) => e.$type?.includes("Profile") && !e.$recipeTypes) ?? {};
  const positions = entitiesOfType(included, "Position");
  const education = entitiesOfType(included, "Education");
  const skills = entitiesOfType(included, "Skill");
  const certifications = entitiesOfType(included, "Certification");
  const geoEntities = entitiesOfType(included, "Geo");

  const location =
    textOf(profile.geoLocation) ??
    geoEntities.find((g: any) => g.entityUrn === profile.geoLocation?.geoUrn)?.defaultLocalizedName ??
    null;

  return {
    name: [profile.firstName, profile.lastName].filter(Boolean).join(" "),
    headline: textOf(profile.headline),
    location,
    about: textOf(profile.summary),
    profileImageUrl: profileImageOf(profile),
    experience: positions.map((p: any) => ({
      title: p.title ?? "",
      company: p.companyName ?? "",
      location: p.locationName ?? null,
      startDate: p.dateRange?.start ? formatVoyagerDate(p.dateRange.start) : null,
      endDate: p.dateRange?.end ? formatVoyagerDate(p.dateRange.end) : null,
      description: textOf(p.description),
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
