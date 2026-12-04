import test from "node:test";
import assert from "node:assert/strict";

const originalFfmpegPath = process.env.FFMPEG_PATH;
process.env.FFMPEG_PATH = "/missing/ffmpeg-for-card-media-test";
const { sendCardMedia } = await import("../lib/cardApi.mjs?media-fallback-test");
const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
if (originalFfmpegPath === undefined) delete process.env.FFMPEG_PATH;
else process.env.FFMPEG_PATH = originalFfmpegPath;

test("falls back to a card thumbnail without adding converter text to the caption", async () => {
  const originalFetch = globalThis.fetch;
  const requestedUrls = [];
  const delivered = [];
  globalThis.fetch = async (url) => {
    requestedUrls.push(String(url));
    return new Response(String(url).includes("thumbnail") ? png : Buffer.from("fake animation bytes"), {
      status: 200,
      headers: { "Content-Type": String(url).includes("thumbnail") ? "image/png" : "image/gif" },
    });
  };
  const sock = {
    async sendMessage(chatId, payload) {
      delivered.push({ chatId, payload });
      return payload;
    },
  };

  try {
    await sendCardMedia(sock, "media-test@g.us", {
      media: "https://cards.example/animated?id=1",
      thumbnail: "https://cards.example/thumbnail.jpg",
      mediaType: "gif",
      tierNum: "UR",
    }, "Card caption");

    assert.equal(requestedUrls.length, 2, "a working thumbnail should not need FFmpeg or another URL-only attempt");
    assert.equal(delivered.length, 1);
    assert.deepEqual(delivered[0].payload.image, png);
    assert.equal(delivered[0].payload.caption, "Card caption");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("tries alternate API images when a card's primary image is unavailable", async () => {
  const originalFetch = globalThis.fetch;
  const requestedUrls = [];
  const delivered = [];
  globalThis.fetch = async (url) => {
    requestedUrls.push(String(url));
    return String(url).includes("primary")
      ? new Response("temporarily unavailable", { status: 502 })
      : new Response(png, {
          status: 200,
          headers: { "Content-Type": "image/png" },
        });
  };
  const sock = {
    async sendMessage(chatId, payload) {
      delivered.push({ chatId, payload });
      return payload;
    },
  };

  try {
    await sendCardMedia(sock, "media-test@g.us", {
      media: "https://cards.example/primary?id=1",
      mediaFallbacks: ["https://cards.example/fallback?id=1"],
      mediaType: "image",
      tierNum: "SSR",
    }, "Card caption");

    assert.deepEqual(requestedUrls, [
      "https://cards.example/primary?id=1",
      "https://cards.example/fallback?id=1",
    ]);
    assert.equal(delivered.length, 1);
    assert.deepEqual(delivered[0].payload.image, png);
    assert.equal(delivered[0].payload.caption, "Card caption");
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("shows a compact still when an oversized GIF has no thumbnail", async () => {
  const originalFetch = globalThis.fetch;
  const requestedUrls = [];
  const delivered = [];
  const gif = Buffer.from("R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=", "base64");
  const mediaUrl = `https://cards.example/large-secret.gif?cache-bust=${Date.now()}-${Math.random()}`;
  globalThis.fetch = async (url) => {
    requestedUrls.push(String(url));
    return new Response(gif, {
      status: 200,
      headers: { "Content-Type": "image/gif", "Content-Length": "32001398" },
    });
  };
  const sock = {
    async sendMessage(chatId, payload) {
      delivered.push({ chatId, payload });
      return payload;
    },
  };

  try {
    await sendCardMedia(sock, "media-test@g.us", {
      media: mediaUrl,
      mediaType: "gif",
      tierNum: "S",
    }, "Large card caption");

    assert.equal(requestedUrls.length, 3, "the large GIF should get a compact-image fallback after video conversion fails");
    assert.equal(delivered.length, 1);
    assert.equal(delivered[0].payload.mimetype, "image/jpeg");
    assert.equal(delivered[0].payload.image[0], 0xff);
    assert.equal(delivered[0].payload.image[1], 0xd8);
    assert.equal(delivered[0].payload.caption, "Large card caption");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
