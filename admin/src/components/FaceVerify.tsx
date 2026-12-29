"use client";
// Free open-source face verification (face-api.js, runs on-device).
// Live camera only after the user taps; blink + head-turn liveness
// challenge; only the 128-d descriptor leaves the device, no photo.
// Convenience-grade, not bank-grade — email/TOTP alternative stays.
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { ScanFace, Eye, ArrowLeft, ArrowRight, Check, Volume2, VolumeX } from "lucide-react";

declare global { interface Window { faceapi?: any } }
const SCRIPT = "https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.15/dist/face-api.js";
const MODELS = "https://cdn.jsdelivr.net/gh/justadudewhohacks/face-api.js@master/weights";

let faceApiPromise: Promise<any> | null = null;
function loadFaceApi() {
  // Singleton: models download once; preload on mount makes tap instant.
  if (!faceApiPromise) faceApiPromise = loadFaceApiOnce().catch(e => { faceApiPromise = null; throw e; });
  return faceApiPromise;
}
async function loadFaceApiOnce() {
  if (!window.faceapi) {
    await new Promise<void>((resolve, reject) => {
      const s = document.createElement("script");
      s.src = SCRIPT; s.onload = () => resolve(); s.onerror = () => reject(new Error("Face library failed to load"));
      document.head.appendChild(s);
    });
  }
  const f = window.faceapi;
  if (!f.nets.tinyFaceDetector.isLoaded) {
    await Promise.all([
      f.nets.tinyFaceDetector.loadFromUri(MODELS),
      f.nets.faceLandmark68Net.loadFromUri(MODELS),
      f.nets.faceRecognitionNet.loadFromUri(MODELS),
    ]);
  }
  return f;
}
const dist = (a: any, b: any) => Math.hypot(a.x - b.x, a.y - b.y);
function ear(eye: any[]) { // eye aspect ratio, drops on blink
  return (dist(eye[1], eye[5]) + dist(eye[2], eye[4])) / (2 * Math.max(1, dist(eye[0], eye[3])));
}

export type FaceChallengeInfo = { challengeToken: string; turnDirection: string; expiresInSeconds?: number };
export type FaceProof = {
  descriptor: number[]; challengeToken: string;
  liveness: { blink: boolean; headTurn: boolean; frames: number; turnDirection: string };
  quality: { score: number; faceRatio: number }; attemptImage: string;
};
export default function FaceVerify({ mode, lang, onDone, challenge: givenChallenge, onProof, label, fullWidth, onBeforeStart, extraBody }: {
  mode: "enroll" | "verify" | "forgot" | "password-change"; lang: string; onDone?: () => void;
  label?: string; fullWidth?: boolean; onBeforeStart?: () => Promise<void>;
  extraBody?: () => any;
  // Forgot-password: server already issued the challenge (no login yet),
  // and the proof goes back with the forgot-password request itself.
  challenge?: FaceChallengeInfo | null;
  onProof?: (proof: FaceProof) => Promise<void>;
}) {
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState("");
  const [step, setStep] = useState("");
  const [busy, setBusy] = useState(false);
  const [lowLight, setLowLight] = useState(false);
  // Voice instructions (King): speak each step once, text stays on screen.
  const [muted, setMuted] = useState(() => { try { return localStorage.getItem("firoza-face-voice-muted") === "1"; } catch { return false; } });
  const mutedRef = useRef(muted); mutedRef.current = muted;
  const spokenRef = useRef("");
  const speakStep = (stepKey: string) => {
    if (mutedRef.current || spokenRef.current === stepKey) return; // once per step, no repeat loop
    const text = stepKey === "blink" ? L("বাম চোখের পলক ফেলুন", "Blink your left eye")
      : stepKey === "left" ? L("মাথা বামে ঘোরান", "Turn your head left")
      : stepKey === "right" ? L("মাথা ডানে ঘোরান", "Turn your head right")
      : stepKey === "up" ? L("মাথা উপরে তুলুন", "Lift your head up")
      : stepKey === "done" ? L("সোজা তাকান", "Look straight") : "";
    if (!text || !("speechSynthesis" in window)) return;
    spokenRef.current = stepKey;
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = lang === "en" ? "en-US" : "bn-BD";
      const v = window.speechSynthesis.getVoices().find(v => v.lang?.toLowerCase().startsWith(lang === "en" ? "en" : "bn"));
      if (v) u.voice = v;
      u.rate = 1;
      window.speechSynthesis.speak(u);
    } catch {}
  };
  const toggleMute = () => setMuted(m => {
    const next = !m;
    try { localStorage.setItem("firoza-face-voice-muted", next ? "1" : "0"); } catch {}
    if (next) { try { window.speechSynthesis?.cancel(); } catch {} }
    return next;
  });
  const stop = () => { streamRef.current?.getTracks().forEach(t => t.stop()); streamRef.current = null; setOpen(false); try { window.speechSynthesis?.cancel(); } catch {} };
  useEffect(() => () => stop(), []);
  // Preload library + models in idle time so tapping Verify is fast.
  useEffect(() => {
    const idle = (window as any).requestIdleCallback || ((f: any) => setTimeout(f, 800));
    loadFaceApi().catch(() => {}); const id = idle(() => {});
    return () => { try { (window as any).cancelIdleCallback?.(id); } catch {} };
  }, []);

  async function start() {
    if (busy) return;
    setBusy(true); setOpen(true); setLowLight(false); spokenRef.current = "";
    setTimeout(() => videoRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }), 150);
    setStatus(L("ক্যামেরা চালু হচ্ছে…", "Starting camera…"));
    try {
      if (onBeforeStart) await onBeforeStart();
      // Parallel: challenge + models + camera together (was sequential).
      const [challenge, faceapi, stream] = await Promise.all([
        givenChallenge || api("/api/auth/security/face/challenge", {
          method: "POST", body: JSON.stringify({ purpose: mode }),
        }).then(d => d.data),
        loadFaceApi(),
        navigator.mediaDevices.getUserMedia({
          video: { facingMode: "user", width: { ideal: 480 }, height: { ideal: 360 } },
          audio: false }),
      ]);
      streamRef.current = stream;
      const video = videoRef.current!;
      video.srcObject = stream;
      await video.play();
      // Low-light help: detection runs on a brightened canvas copy
      // (brightness + contrast), and the screen itself becomes a
      // soft white light (glow ring) when the room is dark.
      const work = document.createElement("canvas");
      work.width = 480; work.height = 360;
      const wctx = work.getContext("2d", { willReadFrequently: true })!;
      const probe = document.createElement("canvas"); probe.width = 32; probe.height = 24;
      const pctx = probe.getContext("2d", { willReadFrequently: true })!;
      let frameNo = 0;
      const enhancedFrame = () => {
        frameNo++;
        if (frameNo % 12 === 1) {
          try {
            pctx.drawImage(video, 0, 0, 32, 24);
            const px = pctx.getImageData(0, 0, 32, 24).data;
            let sum = 0; for (let i = 0; i < px.length; i += 16) sum += (px[i] + px[i + 1] + px[i + 2]) / 3;
            setLowLight(sum / (px.length / 16) < 70);
          } catch {}
        }
        try { (wctx as any).filter = "brightness(1.7) contrast(1.25) saturate(1.1)"; } catch {}
        wctx.drawImage(video, 0, 0, work.width, work.height);
        try { (wctx as any).filter = "none"; } catch {}
        return work;
      };
      let blink = false, headTurn = false, frames = 0, earLow = false, quality = 0, faceRatio = 0;
      let descriptor: number[] | null = null;
      const deadline = Date.now() + 30000;
      setStep("blink"); setStatus(L("বাম চোখের পলক ফেলুন", "Blink your left eye")); speakStep("blink");
      const detectorOpts = new faceapi.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.25 });
      let lastStep = "";
      while (Date.now() < deadline && !(blink && headTurn && frames >= 5)) {
        // Landmarks only in the loop — the heavy recognition net runs
        // ONCE at the end (was every frame: main slowness).
        const det = await faceapi.detectSingleFace(enhancedFrame(), detectorOpts).withFaceLandmarks();
        if (det) {
          frames++;
          const lm = det.landmarks;
          // King 2026-12-29: voice e "বাম চোখের পলক ফেলুন" — left eye
          // wink detect (left bondho, right khola). Dui chokh eksathe
          // blink korleo pass, jate kew atke na jay.
          const eL = ear(lm.getLeftEye()), eR = ear(lm.getRightEye());
          const e = (eL + eR) / 2;
          if (eL < 0.21 && eR > 0.19) earLow = true;
          if (e < 0.21) earLow = true;
          if (earLow && eL > 0.23) blink = true;
          const nose = lm.getNose()[3], left = lm.getLeftEye()[0], right = lm.getRightEye()[3];
          const ratio = (nose.x - left.x) / Math.max(1, right.x - left.x);
          if (challenge.turnDirection === "left" ? ratio < 0.38 : ratio > 0.62) headTurn = true;
          quality = Math.max(quality, det.detection.score || 0);
          faceRatio = Math.max(faceRatio, det.detection.box.width / work.width);
          const nextStep = !blink ? "blink" : !headTurn ? challenge.turnDirection : "done";
          if (nextStep !== lastStep) {
            lastStep = nextStep; setStep(nextStep);
            setStatus(nextStep === "blink" ? L("বাম চোখের পলক ফেলুন", "Blink your left eye")
              : nextStep === "done" ? L("সোজা তাকান", "Look straight")
              : challenge.turnDirection === "left" ? L("মাথা বামে ঘোরান", "Turn head left") : L("মাথা ডানে ঘোরান", "Turn head right"));
            speakStep(nextStep);
          }
        }
        if (!det) await new Promise(r => setTimeout(r, 10));
      }
      // One descriptor capture, face straight, best of a few quick tries.
      if (blink && headTurn) {
        const capDeadline = Date.now() + 4000;
        while (Date.now() < capDeadline && !descriptor) {
          const det = await faceapi.detectSingleFace(enhancedFrame(), detectorOpts)
            .withFaceLandmarks().withFaceDescriptor();
          if (det) {
            frames++;
            descriptor = Array.from(det.descriptor as Float32Array);
            quality = Math.max(quality, det.detection.score || 0);
            faceRatio = Math.max(faceRatio, det.detection.box.width / work.width);
          } else await new Promise(r => setTimeout(r, 30));
        }
      }
      if (!descriptor || !blink || !headTurn || frames < 5)
        throw new Error(L("লাইভ ফেস ধরা যায়নি — ভালো আলোতে আবার চেষ্টা করুন",
          "Live face not detected — retry in good light"));
      const canvas = document.createElement("canvas");
      canvas.width = 240; canvas.height = Math.round(240 * video.videoHeight / Math.max(1, video.videoWidth));
      canvas.getContext("2d")?.drawImage(enhancedFrame(), 0, 0, canvas.width, canvas.height);
      const attemptImage = canvas.toDataURL("image/jpeg", 0.7);
      const proof: FaceProof = { descriptor, challengeToken: challenge.challengeToken,
        liveness: { blink, headTurn, frames, turnDirection: challenge.turnDirection },
        quality: { score: quality, faceRatio }, attemptImage };
      if (mode === "forgot" || mode === "password-change") {
        if (!onProof) throw new Error("Face verification unavailable");
        await onProof(proof);
      } else {
        await api(`/api/auth/security/face/${mode}`, {
          method: "POST", body: JSON.stringify({ ...proof, ...(extraBody ? extraBody() : {}) }),
        });
      }
      setStatus((mode === "enroll"
        ? L("ফেস নিবন্ধন হয়েছে", "Face enrolled")
        : L("ফেস মিলেছে", "Face verified")));
      stop(); onDone?.();
    } catch (e: any) {
      setStatus(e?.message || "Face verification failed");
      stop();
    } finally { setBusy(false); }
  }

  return (
    <div className="mt-3">
      <button type="button" disabled={busy} onClick={start}
        className={`grad text-white font-black rounded-full disabled:opacity-40 inline-flex items-center justify-center gap-2 ${fullWidth ? "w-full px-5 py-3.5 text-base" : "px-5 py-2"}`}>
        <ScanFace size={fullWidth ? 20 : 17} aria-hidden="true" />{label || (mode === "enroll" ? L("Face সেট করুন", "Set up Face")
          : mode === "forgot" ? L("Face যাচাই", "Verify Face")
          : L("Face যাচাই", "Verify Face"))}
      </button>
      {open && (
        <div className="relative mt-3 w-full max-w-xs mx-auto overflow-hidden rounded-[2rem] bg-black">
          <video ref={videoRef} playsInline muted className="w-full aspect-[3/4] object-cover -scale-x-100 brightness-[1.35] contrast-[1.1]" />
          {lowLight && <div className="pointer-events-none absolute inset-0 rounded-[2rem] border-[14px] border-white shadow-[0_0_90px_45px_rgba(255,255,255,0.95)]" aria-hidden="true" />}
          <div className="pointer-events-none absolute inset-0" style={{ background: "radial-gradient(ellipse 62% 46% at 50% 44%, transparent 62%, rgba(0,0,0,.72) 63%)" }} />
          <div className={`pointer-events-none absolute left-1/2 top-[44%] h-[62%] w-[72%] -translate-x-1/2 -translate-y-1/2 rounded-[50%] border-4 border-dashed ${step === "done" ? "border-green-400" : "border-white"}`} />
          <button type="button" onClick={toggleMute} aria-label={muted ? L("ভয়েস চালু করুন", "Turn voice on") : L("ভয়েস বন্ধ করুন", "Mute voice")}
            className="absolute right-3 top-3 z-10 rounded-full bg-black/70 p-2.5 text-white">
            {muted ? <VolumeX size={20} aria-hidden="true" /> : <Volume2 size={20} aria-hidden="true" />}
          </button>
          <div className="absolute inset-x-3 bottom-3 rounded-2xl bg-black/70 px-3 py-2 text-center text-white">
            <p className="text-lg font-black flex items-center justify-center gap-2">{step === "blink" ? <Eye size={20} aria-hidden="true" /> : step === "left" ? <ArrowLeft size={20} aria-hidden="true" /> : step === "right" ? <ArrowRight size={20} aria-hidden="true" /> : step === "done" ? <Check size={20} aria-hidden="true" /> : null}{status}</p>
            <p className="text-xs font-bold text-white/80">{lowLight ? L("আলো কম — স্ক্রিনের আলো মুখের কাছে রাখুন", "Low light — keep the screen light near your face") : L("পলক • বাম • ডান • উপর • নিচ", "Blink • Left • Right • Up • Down")}</p>
          </div>
        </div>
      )}
      {status && <p role="status" className="text-sm font-bold mt-2">{status}</p>}
    </div>
  );
}
