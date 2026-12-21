import { describe, it, expect, beforeAll, afterAll } from "vitest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { Notification, Reminder } from "../src/models";
import { fireDueReminders } from "../src/reminder-scheduler";

let mongo: MongoMemoryServer;
beforeAll(async () => { mongo = await MongoMemoryServer.create(); await mongoose.connect(mongo.getUri()); }, 120000);
afterAll(async () => { await mongoose.disconnect(); await mongo.stop(); });

describe("Server reminder scheduler (screen-off push)", () => {
  it("fires due reminders once, advances nextAt, skips future/inactive", async () => {
    const now = new Date();
    await Reminder.create([
      { title: "Due reminder", message: "stock আনুন", intervalMinutes: 60, nextAt: new Date(now.getTime() - 1000), isActive: true },
      { title: "Future", message: "", intervalMinutes: 60, nextAt: new Date(now.getTime() + 3600_000), isActive: true },
      { title: "Inactive", message: "", intervalMinutes: 60, nextAt: new Date(now.getTime() - 1000), isActive: false },
    ]);
    expect(await fireDueReminders(now)).toBe(1);
    expect(await fireDueReminders(now)).toBe(0); // no double fire
    const due: any = await Reminder.findOne({ title: "Due reminder" });
    expect(due.lastFiredAt).toBeTruthy();
    expect(+new Date(due.nextAt)).toBeGreaterThan(+now);
    expect(await Notification.countDocuments({ type: "reminder", title: "Due reminder" })).toBe(1);
  });
});
