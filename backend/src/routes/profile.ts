import { Router } from "express";
import { getCached, setCached } from "../middleware/cache";
import { fetchProfile } from "../services/linkedinClient";
import { parseProfile } from "../services/parser";
import { ProfileApiError } from "../types/schema";

export const profileRouter = Router();

const LINKEDIN_PROFILE_URL_RE = /^https?:\/\/(www\.)?linkedin\.com\/in\/[^/?#]+\/?(\?.*)?$/i;

profileRouter.post("/v1/profile", async (req, res) => {
  const { url } = req.body ?? {};

  if (typeof url !== "string" || !LINKEDIN_PROFILE_URL_RE.test(url)) {
    return res.status(400).json({
      error: {
        code: "INVALID_URL",
        message: "Provide a valid LinkedIn profile URL, e.g. https://www.linkedin.com/in/someone",
      },
    });
  }

  const cached = getCached(url);
  if (cached) {
    return res.json(cached);
  }

  try {
    const raw = await fetchProfile(url);
    const profile = parseProfile(raw);
    setCached(url, profile);
    return res.json(profile);
  } catch (err) {
    if (err instanceof ProfileApiError) {
      return res.status(err.status).json({ error: { code: err.code, message: err.message } });
    }
    return res.status(500).json({
      error: { code: "UPSTREAM_ERROR", message: "Unexpected server error." },
    });
  }
});
