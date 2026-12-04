const cache = new Map(), pending = new Map();
const MAX_BYTES = 8 * 1024 * 1024, CACHE_BYTES = 16 * 1024 * 1024;
let retainedBytes = 0;
export function rasterMime(bytes) {
  if (bytes.subarray(0, 4).equals(Buffer.from([137, 80, 78, 71]))) return "image/png";
  if (bytes[0] === 255 && bytes[1] === 216) return "image/jpeg";
  if (bytes.subarray(0, 3).toString() === "GIF") return "image/gif";
  if (bytes.subarray(0, 4).toString() === "RIFF" && bytes.subarray(8, 12).toString() === "WEBP") return "image/webp";
  return null;
}
export async function downloadRaster(url) {
  const parsed = new URL(url);
  if (parsed.protocol !== "https:") throw new Error("HTTPS media required");
  const hit = cache.get(url);
  if (hit && hit.expiresAt > Date.now()) return hit.media;
  if (hit) { retainedBytes -= hit.media.image.length; cache.delete(url); }
  if (pending.has(url)) return pending.get(url);
  const request = (async () => {
    let response;
    try {
      response = await fetch(url, { signal: AbortSignal.timeout(6000),
        headers: { Accept: "image/*", "User-Agent": "AIDORU-Media/1.0" } });
    } catch (error) {
      error.convertible = true;
      throw error;
    }
    if (!response.ok) {
      const error = new Error("Image unavailable (HTTP " + response.status + ")");
      error.status = response.status;
      throw error;
    }
    if (Number(response.headers.get("content-length")) > MAX_BYTES) {
      const error = new Error("Image exceeds direct-send size limit");
      error.convertible = true;
      throw error;
    }
    let image;
    if (response.body?.getReader) {
      const reader = response.body.getReader(), chunks = [];
      let size = 0;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > MAX_BYTES) { try { await reader.cancel(); } catch {} const error = new Error("Image exceeds direct-send size limit"); error.convertible = true; throw error; }
          chunks.push(Buffer.from(value));
        }
        image = Buffer.concat(chunks, size);
      } finally { reader.releaseLock(); }
    } else image = Buffer.from(await response.arrayBuffer());
    if (image.length > MAX_BYTES) {
      const error = new Error("Image exceeds direct-send size limit");
      error.convertible = true;
      throw error;
    }
    const mimetype = rasterMime(image);
    if (!mimetype) {
      const error = new Error("Not a supported raster image");
      error.convertible = /^image\/(?:avif|bmp|tiff|heic|heif|svg\+xml)(?:;|$)/i.test(response.headers.get("content-type") || "");
      throw error;
    }
    const media = { image, mimetype };
    cache.set(url, { media, expiresAt: Date.now() + 5 * 60_000 });
    retainedBytes += image.length;
    while (cache.size > 64 || retainedBytes > CACHE_BYTES) {
      const first = cache.keys().next().value;
      retainedBytes -= cache.get(first).media.image.length; cache.delete(first);
    }
    return media;
  })();
  pending.set(url, request);
  try { return await request; } finally { if (pending.get(url) === request) pending.delete(url); }
}
