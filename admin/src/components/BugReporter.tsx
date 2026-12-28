"use client";
// King 2026-12-28: bug hole Admin notification — global error reporter.
import { useEffect } from "react";
import { installBugReporter } from "@/lib/bug-report";
export default function BugReporter() {
  useEffect(() => { installBugReporter(); }, []);
  return null;
}
