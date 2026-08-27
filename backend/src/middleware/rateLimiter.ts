import pLimit from "p-limit";
import { env } from "../config/env";

const limit = pLimit(env.maxConcurrentRequests);

function randomDelay(): Promise<void> {
  const ms = env.minDelayMs + Math.random() * (env.maxDelayMs - env.minDelayMs);
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Wraps an outbound LinkedIn call so it respects the global concurrency cap
 * and adds a randomized delay before firing, to keep our traffic pattern
 * from looking like a bot hammering the API.
 */
export function throttledLinkedInCall<T>(fn: () => Promise<T>): Promise<T> {
  return limit(async () => {
    await randomDelay();
    return fn();
  });
}
