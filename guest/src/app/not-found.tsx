import Link from "next/link";
import { SearchX, Home } from "lucide-react";
export default function NotFound() {
  return (
    <div className="min-h-[50vh] grid place-items-center p-6 text-center">
      <div className="bg-white rounded-3xl shadow-sm p-8 max-w-md w-full">
        <p className="mb-3 grid place-items-center text-purple-300"><SearchX size={64} strokeWidth={1.4} aria-hidden="true" /></p>
        <h1 className="text-2xl font-black">পেজটি পাওয়া যায়নি</h1>
        <p className="text-slate-500 mt-2">Page not found — লিংকটি ভুল হতে পারে।</p>
        <Link href="/" className="grad text-white font-bold px-6 min-h-11 inline-flex items-center gap-1.5 rounded-full mt-5"><Home size={17} aria-hidden="true" />হোমে যান / Home</Link>
      </div>
    </div>
  );
}
