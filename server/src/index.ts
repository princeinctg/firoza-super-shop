import "dotenv/config";
import mongoose from "mongoose";
import { createApp } from "./app";
import { startStatementScheduler } from "./email";
import { startReminderScheduler } from "./reminder-scheduler";
const port = Number(process.env.PORT) || 4000;
mongoose.connect(process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/firoza-super-shop")
  .then(() => {
    console.log("MongoDB connected");
    createApp().listen(port, () => console.log(`Firoza API on :${port}`));
    // Monthly (month-end) + yearly statement emails to admin, Asia/Dhaka.
    startStatementScheduler();
    // Reminder push with screen off / site closed (server-side firing).
    startReminderScheduler();
  })
  .catch(e => { console.error("MongoDB connection failed", e.message); process.exit(1); });
