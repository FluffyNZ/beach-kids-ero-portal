"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import { sendMorningEmailTest, setMorningEmail, type MorningEmailResult } from "@/lib/actions/morning-email";

type Feedback = { tone: "ready" | "error"; text: string } | null;

/** My account → Morning email: on or off for you, and a test copy to yourself. */
export function MorningEmailPanel({ on, available, canUse, email }: { on: boolean; available: boolean; canUse: boolean; email: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [busy, setBusy] = useState<"toggle" | "test" | null>(null);
  const [feedback, setFeedback] = useState<Feedback>(null);

  function run(kind: "toggle" | "test", task: () => Promise<MorningEmailResult>) {
    setFeedback(null);
    setBusy(kind);
    startTransition(async () => {
      const r = await task();
      setBusy(null);
      setFeedback(r.ok ? { tone: "ready", text: r.message } : { tone: "error", text: r.error });
      if (r.ok && kind === "toggle") router.refresh();
    });
  }

  if (!canUse) {
    return <p className="text-sm text-charcoal/80" data-morning="admin-only">Only admin logins can get the morning email.</p>;
  }

  return (
    <div className="flex flex-col gap-3" data-morning="panel">
      <p className="text-sm text-charcoal">
        Home&apos;s Today and Needs you, emailed to <span className="font-medium">{email}</span> at 7am on weekdays. It never includes pay parity or payroll details.
      </p>
      <p className="text-sm" data-morning="state">
        <span className="font-medium">{on ? "On for you" : "Off for you"}</span>
        {!available && <span className="mt-0.5 block text-charcoal/70">Needs the latest database update (0133) before it can be turned on. You can still send yourself a test copy.</span>}
      </p>
      <div className="flex flex-col gap-2 sm:flex-row">
        <button
          type="button"
          className={on ? "btn-ghost min-h-[44px]" : "btn-primary min-h-[44px]"}
          disabled={pending || !available}
          onClick={() => run("toggle", () => setMorningEmail(!on))}
          data-morning="toggle"
        >
          {busy === "toggle" ? "Saving…" : on ? "Turn off" : "Turn on"}
        </button>
        <button type="button" className="btn-ghost min-h-[44px]" disabled={pending} onClick={() => run("test", () => sendMorningEmailTest())} data-morning="test">
          {busy === "test" ? "Sending…" : "Send me a test copy"}
        </button>
      </div>
      <p aria-live="polite" className="min-h-[1.25rem] text-sm">
        {feedback && (
          <span role={feedback.tone === "error" ? "alert" : "status"} data-morning="feedback" className={cn("text-charcoal", feedback.tone === "error" && "font-medium text-status-action")}>
            {feedback.text}
          </span>
        )}
      </p>
    </div>
  );
}
