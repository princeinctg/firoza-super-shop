"use client";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { MessageCircle, X, Send, Bot } from "lucide-react";
import { api } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import { usePathname } from "next/navigation";

type Msg = { from: "user" | "agent"; text: string };
export default function ChatWidget() {
  const { lang, t } = useLang();
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]); // greeting rendered from dict below (follows language)
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [msgs, open]);
  // King: product-page sticky Chat button opens this widget.
  useEffect(() => { const openChat = () => setOpen(true); window.addEventListener("firoza-open-chat", openChat); return () => window.removeEventListener("firoza-open-chat", openChat); }, []);
  const pathname = usePathname();
  if (["/login","/register","/cart","/checkout"].includes(pathname) || pathname.startsWith("/profile")) return null; // clean auth pages (King)
  if (pathname === "/orders" || pathname.startsWith("/orders/")) return null; // King: no corner chat logo overlapping orders
  const onProduct = pathname.startsWith("/product/"); // sticky Chat|Buy|Add bar owns the bottom there

  async function send(e: any) {
    e.preventDefault();
    const text = input.trim();
    if (!text || busy) return;
    setInput(""); setBusy(true);
    setMsgs(m => [...m, { from: "user", text }]);
    try {
      const d = await api("/api/agent/chat", { method: "POST", body: JSON.stringify({ message: text, lang }) });
      setMsgs(m => [...m, { from: "agent", text: d.reply }]);
    } catch {
      setMsgs(m => [...m, { from: "agent", text: t("chatOffline") }]);
    }
    setBusy(false);
  }
  return (
    <>
      {!onProduct && <button onClick={() => setOpen(!open)} aria-label={t("chatOpen")} aria-expanded={open}
        className="fixed bottom-24 md:bottom-5 right-3.5 sm:right-5 z-[60] h-12 px-4 inline-flex items-center gap-2 grad text-white font-black text-sm rounded-full shadow-xl ring-2 ring-white hover:scale-105 active:scale-95 transition">
        {open ? <X className="text-white" /> : <><MessageCircle className="fill-white text-white" size={20} />{lang === "en" ? "Chat" : "চ্যাট"}</>}
      </button>}
      <AnimatePresence>
        {open && (
          <motion.div initial={{ opacity: 0, y: 30, scale: 0.95 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 30, scale: 0.95 }}
            className="fixed bottom-40 lg:bottom-24 right-3 sm:right-5 z-[60] w-[calc(100vw-24px)] max-w-sm bg-white rounded-3xl shadow-2xl overflow-hidden flex flex-col" style={{ height: "min(520px, 70dvh)" }}>
            <div className="grad text-white px-4 py-3 flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <b className="inline-flex items-center gap-1.5"><Bot size={17} aria-hidden="true" />{t("chatTitle")}</b>
                <p className="text-xs text-white/85">{t("chatSub")}</p>
              </div>
              <button onClick={() => setOpen(false)} aria-label={t("close")} className="shrink-0 grid h-8 w-8 place-items-center rounded-full bg-white/20 hover:bg-white/30 transition"><X size={17} /></button>
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-2 bg-[#fbfaff]">
              <div className="max-w-[85%] px-3.5 py-2.5 rounded-2xl text-sm whitespace-pre-line break-words bg-white shadow-sm rounded-bl-md">{t("chatGreeting")}</div>
              {msgs.map((m, i) => (
                <div key={i} className={`max-w-[85%] px-3.5 py-2.5 rounded-2xl text-sm whitespace-pre-line break-words ${m.from === "user" ? "ml-auto grad text-white rounded-br-md" : "bg-white shadow-sm rounded-bl-md"}`}>{m.text}</div>
              ))}
              {busy && <div className="bg-white shadow-sm rounded-2xl rounded-bl-md px-3.5 py-2.5 text-sm w-fit animate-pulse">{t("thinking")}</div>}
              <div ref={endRef} />
            </div>
            <form onSubmit={send} className="flex gap-2 p-3 border-t">
              <input value={input} maxLength={1000} onChange={e => setInput(e.target.value)} placeholder={t("chatPlaceholder")} aria-label={t("chatPlaceholder")} className="flex-1 border rounded-full px-4 py-2.5 outline-none focus:border-purple-500 min-w-0" />
              <button className="grad text-white rounded-full p-3" aria-label={t("send")}><Send size={17} /></button>
            </form>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
