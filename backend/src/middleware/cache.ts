import { env } from "../config/env";
import { LinkedInProfile } from "../types/schema";

interface CacheEntry {
  value: LinkedInProfile;
  expiresAt: number;
}

const store = new Map<string, CacheEntry>();

export function getCached(key: string): LinkedInProfile | null {
  const entry = store.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    store.delete(key);
    return null;
  }
  return entry.value;
}

export function setCached(key: string, value: LinkedInProfile): void {
  store.set(key, { value, expiresAt: Date.now() + env.cacheTtlMs });
}
