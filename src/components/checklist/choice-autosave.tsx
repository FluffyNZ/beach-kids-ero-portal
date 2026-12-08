"use client";

import { useEffect, useId, useState } from "react";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import { InlineSaveStatus } from "./unsaved-guard";

export type ChoiceOption<T extends string> = { value: T; label: string; tone: "ready" | "attention" | "action" | "neutral" };

const TONE_ON: Record<ChoiceOption<string>["tone"], string> = {
  ready: "border-status-ready bg-status-readyBg",
  attention: "border-status-attention bg-status-attentionBg",
  action: "border-status-action bg-status-actionBg",
  neutral: "border-charcoal/40 bg-charcoal/[0.06]",
};

/**
 * A row of choices that saves as soon as one is picked, with Saving… /
 * Saved / the error right beside it. If saving fails the previous choice
 * comes back, so the screen never shows something that isn't recorded.
 */
export function ChoiceAutosave<T extends string>({
  legend,
  value,
  options,
  onSave,
  onSaved,
}: {
  legend: string;
  value: T;
  options: ChoiceOption<T>[];
  onSave: (next: T) => Promise<{ success: true } | { success: false; error: string }>;
  onSaved?: (next: T) => void;
}) {
  const router = useRouter();
  const uid = useId();
  const [current, setCurrent] = useState<T>(value);
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (state !== "saving") setCurrent(value);
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps

  async function choose(next: T) {
    if (next === current || state === "saving") return;
    const previous = current;
    setCurrent(next);
    setState("saving");
    setError(null);
    try {
      const res = await onSave(next);
      if (!res.success) {
        setCurrent(previous);
        setState("error");
        setError(res.error);
        return;
      }
      setState("saved");
      onSaved?.(next);
      router.refresh();
    } catch {
      setCurrent(previous);
      setState("error");
      setError("Couldn’t save. Check your connection and try again.");
    }
  }

  return (
    <fieldset>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <legend className="text-sm font-medium text-charcoal">{legend}</legend>
        <InlineSaveStatus state={state} error={error} />
      </div>
      <div role="radiogroup" aria-label={legend} className="flex flex-wrap gap-2">
        {options.map((o) => {
          const on = o.value === current;
          return (
            <label
              key={o.value}
              className={cn(
                "flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm font-medium text-charcoal transition-colors focus-within:ring-2 focus-within:ring-lilac-600",
                on ? TONE_ON[o.tone] : "border-charcoal/15 bg-white hover:bg-charcoal/5",
                state === "saving" && "cursor-wait"
              )}
            >
              <input
                type="radio"
                name={uid}
                value={o.value}
                checked={on}
                disabled={state === "saving"}
                onChange={() => choose(o.value)}
                className="h-4 w-4 accent-charcoal"
              />
              {o.label}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
