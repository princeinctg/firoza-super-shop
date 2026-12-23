"use client";
// King: customer account problem-fix tools (admin + operator customer
// detail). Registered customers only. Server: POST
// /api/admin/customers/:id/fix {action, reason} — operator email/phone
// stay masked server-side; these buttons still work for operator.
import { useEffect, useState } from "react";
import { Ban, CircleCheck, KeyRound, LoaderCircle, LockOpen, LogOut, Mail, Wrench } from "lucide-react";
import { api, pickServerMessage } from "@/lib/api";
import { useLang } from "@/lib/i18n";

type FixAction = "block" | "unblock" | "revoke-sessions" | "send-password-reset";

export default function CustomerFixTools({ id, customer, onBlockedChange }: {
  id: string;
  customer: any;
  onBlockedChange?: (isBlocked: boolean) => void;
}) {
  const { lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const [blocked, setBlocked] = useState(!!customer?.isBlocked);
  const [busy, setBusy] = useState<FixAction | "">("");
  const [msg, setMsg] = useState("");
  const [ok, setOk] = useState(true);
  useEffect(() => { setBlocked(!!customer?.isBlocked); }, [customer?.isBlocked]);

  if (!customer || customer.isGuest) return null;
  const name = customer.name || L("কাস্টমার", "Customer");

  async function run(action: FixAction) {
    if (busy) return;
    let reason = "";
    if (action === "block") {
      if (!window.confirm(L(
        `"${name}"-এর অ্যাকাউন্ট ব্লক করবেন?\nতিনি আর লগইন/অর্ডার করতে পারবেন না। পরে আনব্লক করা যাবে।`,
        `Block "${name}"'s account?\nThey will not be able to log in or order. You can unblock later.`))) return;
      const r = window.prompt(L(
        "ব্লকের কারণ লিখুন (ঐচ্ছিক — খালি রাখলেও হবে)",
        "Reason for blocking (optional — can leave empty)"), "");
      if (r === null) return; // cancelled at the reason step = abort
      reason = r.trim();
    } else if (action === "unblock") {
      if (!window.confirm(L(`"${name}"-এর অ্যাকাউন্ট আনব্লক করবেন? তিনি আবার লগইন/অর্ডার করতে পারবেন।`,
        `Unblock "${name}"'s account? They will be able to log in and order again.`))) return;
    } else if (action === "revoke-sessions") {
      if (!window.confirm(L(
        `"${name}"-কে সব ডিভাইস থেকে লগআউট করবেন?\nসব ফোন/ব্রাউজারে আবার লগইন করতে হবে।`,
        `Log "${name}" out of all devices?\nThey will have to log in again on every phone/browser.`))) return;
    } else if (!window.confirm(L(
      `"${name}"-এর ইমেইলে পাসওয়ার্ড রিসেট লিংক পাঠাবেন?`,
      `Send a password-reset link to "${name}"'s email?`))) return;

    setBusy(action); setMsg("");
    try {
      const d = await api(`/api/admin/customers/${encodeURIComponent(String(id))}/fix`, {
        method: "POST", body: JSON.stringify({ action, reason }),
      });
      if (action === "block" || action === "unblock") {
        const next = action === "block"
          ? (d?.data?.isBlocked ?? d?.customer?.isBlocked ?? true)
          : (d?.data?.isBlocked ?? d?.customer?.isBlocked ?? false);
        setBlocked(!!next);
        onBlockedChange?.(!!next);
      }
      setOk(true);
      setMsg(d?.message ? pickServerMessage(String(d.message)) : L(
        action === "block" ? "অ্যাকাউন্ট ব্লক হয়েছে"
          : action === "unblock" ? "অ্যাকাউন্ট আনব্লক হয়েছে"
          : action === "revoke-sessions" ? "সব ডিভাইস থেকে লগআউট হয়েছে"
          : "পাসওয়ার্ড রিসেট ইমেইল পাঠানো হয়েছে",
        action === "block" ? "Account blocked"
          : action === "unblock" ? "Account unblocked"
          : action === "revoke-sessions" ? "Logged out of all devices"
          : "Password-reset email sent"));
    } catch (e: any) {
      setOk(false);
      setMsg(e.message || L("কাজটি হয়নি — আবার চেষ্টা করুন", "That did not work — please try again"));
    } finally { setBusy(""); }
  }

  const btn = "inline-flex items-center justify-center gap-2 px-4 min-h-[48px] rounded-xl text-sm font-bold transition active:scale-[0.98] disabled:opacity-50 w-full sm:w-auto";
  const spin = <LoaderCircle size={17} strokeWidth={2.2} aria-hidden="true" className="animate-spin shrink-0" />;
  return (
    <section className="bg-white rounded-2xl shadow-sm border border-slate-200/70 p-5 sm:p-6">
      <h2 className="text-base sm:text-lg font-black flex flex-wrap items-center gap-2">
        <Wrench size={20} strokeWidth={2.2} aria-hidden="true" className="text-purple-700 shrink-0" />
        {L("অ্যাকাউন্ট সমস্যা ঠিক করুন", "Fix account problems")}
        {blocked && (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-black bg-red-100 text-red-700 border border-red-200">
            <Ban size={13} strokeWidth={2.4} aria-hidden="true" /> {L("ব্লক করা", "Blocked")}
          </span>
        )}
      </h2>
      <p className="text-sm text-slate-500 mt-1">
        {L("কাস্টমার লগইন/পাসওয়ার্ডে সমস্যায় পড়লে বা সন্দেহজনক হলে এখান থেকে ঠিক করুন।",
          "Use these when the customer has a login/password problem or looks suspicious.")}
      </p>
      <div className="grid grid-cols-1 sm:flex sm:flex-wrap gap-2.5 mt-4">
        {blocked ? (
          <button type="button" disabled={!!busy} onClick={() => run("unblock")}
            className={`${btn} bg-green-600 text-white shadow-sm hover:bg-green-700`}>
            {busy === "unblock" ? spin : <LockOpen size={17} strokeWidth={2.2} aria-hidden="true" className="shrink-0" />}
            {L("অ্যাকাউন্ট আনব্লক করুন", "Unblock account")}
          </button>
        ) : (
          <button type="button" disabled={!!busy} onClick={() => run("block")}
            className={`${btn} bg-red-600 text-white shadow-sm hover:bg-red-700`}>
            {busy === "block" ? spin : <Ban size={17} strokeWidth={2.2} aria-hidden="true" className="shrink-0" />}
            {L("অ্যাকাউন্ট ব্লক করুন", "Block account")}
          </button>
        )}
        <button type="button" disabled={!!busy} onClick={() => run("revoke-sessions")}
          className={`${btn} bg-white border border-slate-200 text-slate-700 hover:bg-slate-50`}>
          {busy === "revoke-sessions" ? spin : <LogOut size={17} strokeWidth={2.2} aria-hidden="true" className="shrink-0" />}
          {L("সব ডিভাইস থেকে লগআউট", "Logout all devices")}
        </button>
        <button type="button" disabled={!!busy || !customer.email} onClick={() => run("send-password-reset")}
          title={!customer.email ? L("এই অ্যাকাউন্টে ইমেইল নেই", "This account has no email") : undefined}
          className={`${btn} bg-white border border-slate-200 text-slate-700 hover:bg-slate-50`}>
          {busy === "send-password-reset" ? spin : <KeyRound size={17} strokeWidth={2.2} aria-hidden="true" className="shrink-0" />}
          {L("পাসওয়ার্ড রিসেট ইমেইল পাঠান", "Send password-reset email")}
        </button>
      </div>
      {!customer.email && (
        <p className="text-xs font-bold text-amber-700 mt-2 flex items-center gap-1.5">
          <Mail size={14} strokeWidth={2.2} aria-hidden="true" className="shrink-0" />
          {L("এই অ্যাকাউন্টে ইমেইল নেই — রিসেট ইমেইল পাঠানো যাবে না।", "This account has no email — a reset email cannot be sent.")}
        </p>
      )}
      {msg && (
        <p role="status" className={`mt-3 text-sm font-bold rounded-xl p-3 break-words flex items-start gap-2 ${ok ? "bg-green-50 text-green-800" : "bg-red-50 text-red-700"}`}>
          {ok && <CircleCheck size={17} strokeWidth={2.2} aria-hidden="true" className="shrink-0 mt-0.5" />}
          <span className="min-w-0">{msg}</span>
        </p>
      )}
    </section>
  );
}
