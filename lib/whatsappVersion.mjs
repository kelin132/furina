const DEFAULT_FALLBACK_VERSION = [2, 3000, 1015901307];

function isValidVersion(version) {
  return (
    Array.isArray(version) &&
    version.length === 3 &&
    version.every((part) => Number.isInteger(part) && part >= 0)
  );
}

async function fetchWithTimeout(fetcher, timeoutMs) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`version lookup timed out after ${timeoutMs}ms`)), timeoutMs);
  });
  const signal = globalThis.AbortSignal?.timeout
    ? globalThis.AbortSignal.timeout(timeoutMs)
    : undefined;
  try {
    return await Promise.race([
      Promise.resolve().then(() => fetcher(signal ? { signal } : {})),
      timeout,
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export async function resolveWhatsAppVersion({
  fetchLatestWaWebVersion,
  fetchLatestBaileysVersion,
  timeoutMs = 8_000,
  fallbackVersion = DEFAULT_FALLBACK_VERSION,
  onLog = () => {},
} = {}) {
  const safeFallback = isValidVersion(fallbackVersion)
    ? [...fallbackVersion]
    : [...DEFAULT_FALLBACK_VERSION];
  const sources = [
    ["WhatsApp live", fetchLatestWaWebVersion],
    ["Baileys repository", fetchLatestBaileysVersion],
  ];

  for (const [source, fetcher] of sources) {
    if (typeof fetcher !== "function") continue;
    try {
      const result = await fetchWithTimeout(fetcher, timeoutMs);
      if (!result?.isLatest) {
        onLog("warn", `${source} version is not marked current; trying the next source.`);
        continue;
      }
      if (!isValidVersion(result.version)) {
        throw new Error("source returned an invalid WhatsApp version");
      }
      onLog("info", `Using ${source} WhatsApp version ${result.version.join(".")}.`);
      return [...result.version];
    } catch (error) {
      onLog("warn", `${source} version lookup failed: ${error?.message || error}`);
    }
  }

  onLog("warn", `Using fallback WhatsApp version ${safeFallback.join(".")}.`);
  return safeFallback;
}
