import "dotenv/config";

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

export const env = {
  port: Number(process.env.PORT ?? 3000),
  linkedinLiAt: requireEnv("LINKEDIN_LI_AT"),
  cacheTtlMs: Number(process.env.CACHE_TTL_MS ?? 30 * 60 * 1000),
  maxConcurrentRequests: Number(process.env.MAX_CONCURRENT_REQUESTS ?? 2),
  minDelayMs: Number(process.env.MIN_DELAY_MS ?? 1000),
  maxDelayMs: Number(process.env.MAX_DELAY_MS ?? 3000),
};
