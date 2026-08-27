import axios from "axios";
import { env } from "../config/env";
import { RawProfileData } from "./parser";

const AUTH_URL = "https://www.linkedin.com/oauth/v2/authorization";
const TOKEN_URL = "https://www.linkedin.com/oauth/v2/accessToken";
const USERINFO_URL = "https://api.linkedin.com/v2/userinfo";

const SCOPES = ["openid", "profile", "email"];

export function buildAuthorizationUrl(state: string): string {
  const params = new URLSearchParams({
    response_type: "code",
    client_id: env.linkedinClientId,
    redirect_uri: env.linkedinRedirectUri,
    state,
    scope: SCOPES.join(" "),
  });
  return `${AUTH_URL}?${params.toString()}`;
}

export async function exchangeCodeForToken(code: string): Promise<string> {
  const response = await axios.post(
    TOKEN_URL,
    new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: env.linkedinRedirectUri,
      client_id: env.linkedinClientId,
      client_secret: env.linkedinClientSecret,
    }),
    { headers: { "content-type": "application/x-www-form-urlencoded" } },
  );
  return response.data.access_token;
}

/**
 * OpenID Connect userinfo endpoint - returns only the profile of the user
 * who just authorized the app. This is the fully ToS-compliant, zero-ban-risk
 * path, but it cannot look up arbitrary linkedin.com/in/ URLs - only "me".
 */
export async function fetchOwnProfile(accessToken: string): Promise<RawProfileData> {
  const response = await axios.get(USERINFO_URL, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const data = response.data;

  return {
    name: [data.given_name, data.family_name].filter(Boolean).join(" ") || data.name,
    headline: null,
    location: data.locale?.country ?? null,
    about: null,
    profileImageUrl: data.picture ?? null,
    experience: [],
    education: [],
    skills: [],
    certifications: [],
    languages: [],
  };
}
