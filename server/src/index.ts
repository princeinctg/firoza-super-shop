import "dotenv/config";
import mongoose from "mongoose";
import { createApp, migrateCloudinaryImagesToMongo } from "./app";
import { startStatementScheduler } from "./email";
import { startReminderScheduler } from "./reminder-scheduler";
import { startGuestExpiryScheduler } from "./guest-expiry";
import { ensureIndexes } from "./models";
import { seedKingCadburySilk20261224 } from "./product-seed-20261224";
import { removePicturelessProducts } from "./pictureless-cleanup";
const port = Number(process.env.PORT) || 4000;
// Fail fast rather than silently running on a localhost DB / dev JWT
// secret if production env is missing.
if (process.env.NODE_ENV === "production"
  && (!process.env.MONGODB_URI || !process.env.JWT_SECRET)) {
  console.error("MONGODB_URI and JWT_SECRET are required in production");
  process.exit(1);
}
// Small pool: Atlas M0 connection limit (King alert 2026-12-28).
// Default maxPoolSize 100 is far more than this shop needs.
mongoose.connect(process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/firoza-super-shop",
  { maxPoolSize: 10, minPoolSize: 0, maxIdleTimeMS: 60_000 })
  .then(() => {
    console.log("MongoDB connected");
    createApp().listen(port, () => console.log(`Firoza API on :${port}`));
    // Monthly (month-end) + yearly statement emails to admin, Asia/Dhaka.
    startStatementScheduler();
    // Reminder push with screen off / site closed (server-side firing).
    startReminderScheduler();
    // Unpaid guest orders auto-expire after 6h, stock released.
    startGuestExpiryScheduler();
    // King: Cloudinary bad — move old pic URLs into MongoDB (idempotent).
    ensureIndexes().catch(() => null);
    migrateCloudinaryImagesToMongo().catch(e => console.error("Mongo pic migration failed", e.message));
    // King 2026-12-24: Cadbury Silk Fruit & Nut / Roast Almond / Hazelnut.
    seedKingCadburySilk20261224().catch(e => console.error("Cadbury Silk seed failed", e.message));
    // King 2026-12-24: pictureless product bad daw (delete, or hide if ordered).
    removePicturelessProducts().catch(e => console.error("Pictureless cleanup failed", e.message));
  })
  .catch(e => { console.error("MongoDB connection failed", e.message); process.exit(1); });
