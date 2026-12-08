"use client";

import { useEffect, useId, useRef, useState } from "react";
import { updateManagementNotes } from "@/lib/actions/criteria";
import { InlineSaveStatus, useUnsavedChanges } from "./unsaved-guard";

/** Management notes: save automatically a moment after you stop typing (and when you leave the box). */
export function NotesField({
  criterionId,
  criterionCode,
  initialValue,
}: {
  criterionId: string;
  criterionCode: string;
  initialValue: string;
}) {
  const uid = useId();
  const [value, setValue] = useState(initialValue);
  const [saved, setSaved] = useState(initialValue);
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(value);
  latest.current = value;

  useUnsavedChanges(`${uid}-notes`, "Management notes", value !== saved);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  async function save(text: string) {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setState("saving");
    setError(null);
    try {
      const res = await updateManagementNotes(criterionId, criterionCode, text);
      if (!res.success) {
        setState("error");
        setError(res.error);
        return;
      }
      setSaved(text);
      setState(latest.current === text ? "saved" : "saving");
    } catch {
      setState("error");
      setError("Not saved — check your connection. Your text is still here.");
    }
  }

  return (
    <div>
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={`${uid}-notes`} className="text-sm font-medium text-charcoal">
          Management notes
        </label>
        <InlineSaveStatus state={value !== saved && state !== "saving" && state !== "error" ? "idle" : state} error={error} />
      </div>
      <textarea
        id={`${uid}-notes`}
        className="input min-h-[110px] resize-y"
        value={value}
        placeholder="What you’ve checked, what’s in place, what’s still to do…"
        onChange={(e) => {
          const next = e.target.value;
          setValue(next);
          setState("idle");
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => save(next), 900);
        }}
        onBlur={() => {
          if (value !== saved) save(value);
        }}
      />
      <p className="mt-1 text-xs text-charcoal/60">
        {value !== saved && state !== "saving" ? "Unsaved changes — saving shortly" : "Saves automatically"}
      </p>
    </div>
  );
}
