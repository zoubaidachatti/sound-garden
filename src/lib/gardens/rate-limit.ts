const SAVE_LIMIT = 10;
const WINDOW_MS = 60_000;

type RateWindow = {
  count: number;
  resetAt: number;
};

const windows = new Map<string, RateWindow>();
let lastCleanupAt = 0;

export function checkGardenSaveRateLimit(clientKey: string, now = Date.now()) {
  if (now - lastCleanupAt >= WINDOW_MS) {
    for (const [key, window] of windows) {
      if (window.resetAt <= now) windows.delete(key);
    }
    lastCleanupAt = now;
  }

  const current = windows.get(clientKey);
  if (!current || current.resetAt <= now) {
    windows.set(clientKey, { count: 1, resetAt: now + WINDOW_MS });
    return { allowed: true, retryAfterSeconds: 0 };
  }

  if (current.count >= SAVE_LIMIT) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((current.resetAt - now) / 1000)),
    };
  }

  current.count += 1;
  return { allowed: true, retryAfterSeconds: 0 };
}

export function getGardenSaveClientKey(request: Request) {
  const trustedProxyIp = request.headers.get("x-real-ip")?.trim();
  if (trustedProxyIp) return trustedProxyIp;

  const forwardedIps = request.headers.get("x-forwarded-for");
  const lastForwardedIp = forwardedIps?.split(",").at(-1)?.trim();
  return lastForwardedIp || "unknown";
}
