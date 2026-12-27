// King 2026-12-27: Vercel only. This serverless entry runs the same
// Express app + same MongoDB on Vercel. Schedulers
// (statements/reminders/guest-expiry) do not run in serverless.
// Mongo connection is cached across warm invocations.
import mongoose from "mongoose";
import { createApp } from "../src/app";
import { ensureIndexes } from "../src/models";

const app = createApp();
let connecting: Promise<unknown> | null = null;

function ensureDb(): Promise<unknown> {
  if (mongoose.connection.readyState === 1) return Promise.resolve();
  if (!connecting) {
    connecting = mongoose
      .connect(process.env.MONGODB_URI || "", { serverSelectionTimeoutMS: 15000 })
      .then(() => ensureIndexes().catch(() => null))
      .catch((e) => { connecting = null; throw e; });
  }
  return connecting;
}

export default async function handler(req: any, res: any) {
  // Health must answer even if the DB is unreachable, so a deploy can be
  // verified (build marker + db state) instead of masking as a 503/500.
  const path = String(req.url || "").split("?")[0];
  if (path === "/api/health") {
    // Wait briefly for the lazy connection so health does not falsely
    // report db:"disconnected" on a cold instance while products work
    // (King keep-alive false alarm 2026-12-27). Still answer 200 with
    // the real db state if the DB is genuinely unreachable.
    await Promise.race([
      ensureDb().catch(() => null),
      new Promise((r) => setTimeout(r, 10_000)),
    ]);
    return app(req, res);
  }
  try {
    await ensureDb();
  } catch {
    res.status(503).json({ success: false, message: "Database connection failed, try again" });
    return;
  }
  return app(req, res);
}
