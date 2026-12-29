// Server-side reminder firing (King: reminder notification with screen off).
// The admin page no longer needs to be open: due reminders fire here and
// go out as Web Push (+ WhatsApp when configured) via alertAdminEverywhere.
import { Notification, Reminder } from "./models";
import { alertAdminEverywhere } from "./push";

/** Next Asia/Dhaka clock time ("HH:MM") strictly after `from`. */
export function nextClockAt(clockTime: string, from = new Date()): Date {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(clockTime || "").trim());
  if (!m) return new Date(from.getTime() + 86400_000);
  const hh = Math.min(23, Number(m[1])), mm = Math.min(59, Number(m[2]));
  // Dhaka = UTC+6, no DST.
  const dhaka = new Date(from.getTime() + 6 * 3600_000);
  let target = Date.UTC(dhaka.getUTCFullYear(), dhaka.getUTCMonth(), dhaka.getUTCDate(), hh, mm) - 6 * 3600_000;
  if (target <= from.getTime()) target += 86400_000;
  return new Date(target);
}

export async function fireDueReminders(now = new Date()): Promise<number> {
  let fired = 0;
  // Atomic claim: advance nextAt first so concurrent ticks / instances
  // cannot double-fire the same reminder.
  for (let i = 0; i < 50; i++) {
    const due: any = await Reminder.findOne({ isActive: true, nextAt: { $lte: now } }).sort({ nextAt: 1 });
    if (!due) break;
    const claimed: any = await Reminder.findOneAndUpdate(
      { _id: due._id, isActive: true, nextAt: due.nextAt },
      { $set: { lastFiredAt: now, nextAt: due.clockTime ? nextClockAt(due.clockTime, now) : new Date(now.getTime() + due.intervalMinutes * 60_000) } },
      { new: true },
    );
    if (!claimed) continue;
    fired++;
    await Notification.create({
      audience: "admin", title: claimed.title, message: claimed.message, type: "reminder", category: "reminder", link: "/reminders",
    }).catch(() => {});
    await alertAdminEverywhere("reminder", `⏰ ${claimed.title}`, claimed.message || "রিমাইন্ডার", "/reminders")
      .catch(() => {});
  }
  return fired;
}

export function startReminderScheduler() {
  const tick = () => { fireDueReminders().catch(e => console.error("Reminder scheduler:", e?.message)); };
  tick();
  setInterval(tick, 30_000).unref?.();
}
