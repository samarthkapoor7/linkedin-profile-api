import crypto from "node:crypto";
import { Router } from "express";
import { getCached, setCached } from "../middleware/cache";
import { buildAuthorizationUrl, exchangeCodeForToken, fetchOwnProfile } from "../services/linkedinOAuth";
import { parseProfile } from "../services/parser";

export const authRouter = Router();

authRouter.get("/auth/linkedin", (req, res) => {
  const state = crypto.randomBytes(16).toString("hex");
  (req.session as any).oauthState = state;
  res.redirect(buildAuthorizationUrl(state));
});

authRouter.get("/auth/linkedin/callback", async (req, res) => {
  const { code, state } = req.query;
  const expectedState = (req.session as any)?.oauthState;

  if (!code || typeof code !== "string" || !state || state !== expectedState) {
    return res.status(400).json({
      error: { code: "INVALID_URL", message: "OAuth state mismatch or missing authorization code." },
    });
  }

  try {
    const accessToken = await exchangeCodeForToken(code);
    (req.session as any).accessToken = accessToken;
    res.redirect("/v1/profile/me");
  } catch {
    res.status(502).json({
      error: { code: "UPSTREAM_ERROR", message: "Failed to complete LinkedIn OAuth exchange." },
    });
  }
});

authRouter.get("/v1/profile/me", async (req, res) => {
  const accessToken = (req.session as any)?.accessToken;
  if (!accessToken) {
    return res.status(401).json({
      error: {
        code: "SESSION_EXPIRED",
        message: "Not logged in. Visit /auth/linkedin to sign in with LinkedIn first.",
      },
    });
  }

  const cacheKey = `me:${accessToken}`;
  const cached = getCached(cacheKey);
  if (cached) return res.json(cached);

  try {
    const raw = await fetchOwnProfile(accessToken);
    const profile = parseProfile(raw);
    setCached(cacheKey, profile);
    return res.json(profile);
  } catch {
    return res.status(502).json({
      error: { code: "UPSTREAM_ERROR", message: "Failed to fetch profile from LinkedIn." },
    });
  }
});
