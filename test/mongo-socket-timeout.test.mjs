import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const fakeMongoSource = "export class MongoClient { constructor(uri, options) { globalThis.__mongoClientOptions = options; } on() {} async connect() { return this; } db(name) { return { name }; } async close() {} }";
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "mongodb") return { url: "test:mongodb", shortCircuit: true };
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === "test:mongodb") return { format: "module", source: fakeMongoSource, shortCircuit: true };
    if (url.endsWith("/lib/logger.mjs")) return { format: "module", source: "export function log() {}", shortCircuit: true };
    if (url.endsWith("/lib/performanceIndexes.mjs")) return { format: "module", source: "export async function ensurePerformanceIndexes() {}", shortCircuit: true };
    return nextLoad(url, context);
  },
});

const previousUri = process.env.MONGO_URI;
const previousSocketTimeout = process.env.MONGO_SOCKET_TIMEOUT_MS;
process.env.MONGO_URI = "mongodb://fixture.invalid";
delete process.env.MONGO_SOCKET_TIMEOUT_MS;
const { connectDb, closeDb } = await import("../lib/mongo.mjs");

test("Mongo sockets default to 30 seconds and keep the configured override", async () => {
  try {
    await connectDb({ skipPerformanceIndexes: true });
    assert.equal(globalThis.__mongoClientOptions.socketTimeoutMS, 30_000);
    await closeDb();
    process.env.MONGO_SOCKET_TIMEOUT_MS = "24000";
    await connectDb({ skipPerformanceIndexes: true });
    assert.equal(globalThis.__mongoClientOptions.socketTimeoutMS, 24_000);
  } finally {
    await closeDb();
    if (previousUri === undefined) delete process.env.MONGO_URI;
    else process.env.MONGO_URI = previousUri;
    if (previousSocketTimeout === undefined) delete process.env.MONGO_SOCKET_TIMEOUT_MS;
    else process.env.MONGO_SOCKET_TIMEOUT_MS = previousSocketTimeout;
  }
});
