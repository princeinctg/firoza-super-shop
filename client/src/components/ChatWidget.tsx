"use client";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { MessageCircle, X, Send } from "lucide-react";
import { api } from "@/lib/api";

type Msg = { from: "user" | "agent"; text: string };
export default function ChatWidget() {
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([{ from: "agent", text: "Assalamu Alaikum! 🛍️ Firoza Super Shop AI assistant. Ask me any product price or stock — e.g. \"Ferrero Rocher price?\"" }]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [msgs, open]);

  async function send(e: any) {
    e.preventDefault();
    const text = input.trim();
    if (!text || busy) return;
    setInput(""); setBusy(true);
    setMsgs(m => [...m, { from: "user", text }]);
    try {
      const d = await api("/api/agent/chat", { method: "POST", body: JSON.stringify({ message: text }) });
      setMsgs(m => [...m, { from: "agent", text: d.reply }]);
    } catch {
      setMsgs(m => [...m, { from: "agent", text: "Sorry, assistant is offline right now. Please try again shortly, or message us on WhatsApp." }]);
    }
    setBusy(false);
  }
  return (
    <>
      <button onClick={() => setOpen(!open)} aria-label="Chat with AI assistant"
        className="fixed bottom-5 right-5 z-[60] grad text-white rounded-full p-4 shadow-2xl hover:scale-110 transition">
        {open ? <X /> : <MessageCircle />}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div initial={{ opacity: 0, y: 30, scale: 0.95 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 30, scale: 0.95 }}
            className="fixed bottom-24 right-3 sm:right-5 z-[60] w-[calc(100vw-24px)] max-w-sm bg-white rounded-3xl shadow-2xl overflow-hidden flex flex-col" style={{ height: "min(520px, 70vh)" }}>
            <div className="grad text-white px-4 py-3">
              <b>Firoza AI Assistant 🤖</b>
              <p className="text-xs text-white/85">Product price, stock & delivery help — owner notified if I can't answer</p>
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-2 bg-[#fbfaff]">
              {msgs.map((m, i) => (
                <div key={i} className={`max-w-[85%] px-3.5 py-2.5 rounded-2xl text-sm whitespace-pre-line ${m.from === "user" ? "ml-auto grad text-white rounded-br-md" : "bg-white shadow-sm rounded-bl-md"}`}>{m.text}</div>
              ))}
              {busy && <div className="bg-white shadow-sm rounded-2xl rounded-bl-md px-3.5 py-2.5 text-sm w-fit animate-pulse">ভাবছি…</div>}
              <div ref={endRef} />
            </div>
            <form onSubmit={send} className="flex gap-2 p-3 border-t">
              <input value={input} onChange={e => setInput(e.target.value)} placeholder="Ask about a product…" className="flex-1 border rounded-full px-4 py-2.5 outline-none focus:border-purple-500 min-w-0" />
              <button className="grad text-white rounded-full p-3" aria-label="Send"><Send size={17} /></button>
            </form>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
