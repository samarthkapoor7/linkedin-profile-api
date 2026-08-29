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
 * Fetches a profile via LinkedIn's internal Voyager API. See README
 * "Reverse-engineering notes" - the classic profileView endpoint (REST,
 * /identity/profiles/{id}/profileView) is confirmed dead (410 Gone) as of
 * this project. This uses the newer "dash" identity endpoint instead, which
 * still returns normalized Voyager JSON rather than the SDUI/protobuf
 * format the profile page's own UI now renders through.
 */
export async function fetchProfile(profileUrl: string): Promise<RawProfileData> {
  const publicId = publicIdFromUrl(profileUrl);

  return throttledLinkedInCall(async () => {
    try {
      const response = await axios.get(`${VOYAGER_BASE}/identity/dash/profiles`, {
        headers: buildVoyagerHeaders(),
        params: {
          q: "memberIdentity",
          memberIdentity: publicId,
          decorationId: "com.linkedin.voyager.dash.deco.identity.profile.FullProfileWithEntities-101",
        },
        timeout: 10_000,
      });
      try {
        return mapVoyagerResponse(response.data);
      } catch (mapErr) {
        console.error("Failed to map Voyager response:", mapErr);
        throw new ProfileApiError("UPSTREAM_ERROR", 502, "Received an unexpected response shape from LinkedIn.");
      }
    } catch (err) {
      if (err instanceof ProfileApiError) throw err;
      throw translateVoyagerError(err);
    }
  });
}

function translateVoyagerError(err: unknown): ProfileApiError {
  if (axios.isAxiosError(err)) {
    const status = err.response?.status;
    console.error(
      "Voyager request failed:",
      status,
      JSON.stringify(err.response?.data)?.slice(0, 500),
    );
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
 * Extracts a plain string from a Voyager field that may be either a flat
 * string or a { text, attributes } rich-text object, depending on which
 * Voyager surface returned it.
 */
/**
 * The FullProfileWithEntities-101 decoration doesn't appear to include a
 * profilePicture field directly (confirmed absent in a live response) -
 * these are the field paths used by other Voyager decorations, tried in
 * order in case a future response shape includes one of them.
 */
function profileImageOf(profile: any): string | null {
  return (
    profile.profilePicture?.displayImageReference?.vectorImage?.rootUrl ??
    profile.profilePicture?.displayImageReference?.rootUrl ??
    profile.profilePicture?.rootUrl ??
    profile.displayPictureUrl ??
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
 * collection-wrapper objects (CollectionResponse/CollectionMetadata, used to
 * paginate/group those entities) whose $type also happens to match a loose
 * substring filter. Wrappers carry $recipeTypes/paging and no real fields,
 * so excluding anything with $recipeTypes keeps only the actual entities.
 */
function entitiesOfType(included: any[], typeSubstring: string): any[] {
  return included.filter((e) => e.$type?.includes(typeSubstring) && !e.$recipeTypes);
}

/**
 * Maps Voyager's normalized response graph (entities keyed by URN, with a
 * top-level "included" array) into our RawProfileData shape.
 */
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
    profile.geoLocationName ??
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
