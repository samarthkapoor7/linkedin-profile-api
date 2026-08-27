import "dotenv/config";

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

const liveMode = process.env.LIVE_MODE === "true";

export const env = {
  port: Number(process.env.PORT ?? 3000),
  sessionSecret: process.env.SESSION_SECRET ?? "dev-only-insecure-secret-change-me",

  // OAuth (Sign in with LinkedIn / OpenID Connect) - the compliant, live path.
  linkedinClientId: process.env.LINKEDIN_CLIENT_ID ?? "",
  linkedinClientSecret: process.env.LINKEDIN_CLIENT_SECRET ?? "",
  linkedinRedirectUri: process.env.LINKEDIN_REDIRECT_URI ?? "http://localhost:3000/auth/linkedin/callback",

  // Voyager reverse-engineered path - disabled unless explicitly opted into.
  // See README "Reverse-engineered Voyager path" for why this defaults off.
  liveMode,
  linkedinLiAt: liveMode ? requireEnv("LINKEDIN_LI_AT") : (process.env.LINKEDIN_LI_AT ?? ""),

  cacheTtlMs: Number(process.env.CACHE_TTL_MS ?? 30 * 60 * 1000),
  maxConcurrentRequests: Number(process.env.MAX_CONCURRENT_REQUESTS ?? 2),
  minDelayMs: Number(process.env.MIN_DELAY_MS ?? 1000),
  maxDelayMs: Number(process.env.MAX_DELAY_MS ?? 3000),
};
