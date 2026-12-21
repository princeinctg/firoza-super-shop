import type { Config } from "tailwindcss";
export default {
  content: ["./src/**/*.{ts,tsx}"],
  darkMode: "class",
  theme: { extend: {
    colors: { royal: "#6d28d9", deep: "#1e3a8a", firozaPink: "#ec4899", firozaCyan: "#06b6d4" },
    fontFamily: { sans: ["'Hind Siliguri'", "'Noto Sans Bengali'", "Inter", "system-ui", "sans-serif"] },
  } },
  plugins: [],
} satisfies Config;
