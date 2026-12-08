"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { FlagIcon } from "@/components/icons";
import { updateFlag } from "@/lib/actions/criteria";
import { InlineSaveStatus, useUnsavedChanges } from "./unsaved-guard";

/** Flag for attention, with a note. Saved with the button; unsaved changes are shown and guarded. */
export function FlagPanel({
  criterionId,
  criterionCode,
  isFlagged: initialFlagged,
  flagNotes: initialNotes,
}: {
  criterionId: string;
  criterionCode: string;
  isFlagged: boolean;
  flagNotes: string | null;
}) {
  const uid = useId();
  const router = useRouter();
  const [saved, setSaved] = useState({ flagged: initialFlagged, notes: initialNotes ?? "" });
  const [flagged, setFlagged] = useState(initialFlagged);
  const [notes, setNotes] = useState(initialNotes ?? "");
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const dirty = flagged !== saved.flagged || (flagged && notes.trim() !== saved.notes.trim());

  useUnsavedChanges(`${uid}-flag`, "Flag", dirty);

  async function save() {
    setState("saving");
    setError(null);
    try {
      const res = await updateFlag(criterionId, criterionCode, { is_flagged: flagged, flag_notes: flagged ? notes.trim() || null : null });
      if (!res.success) {
        setState("error");
        setError(res.error);
        return;
      }
      setSaved({ flagged, notes: flagged ? notes : "" });
      if (!flagged) setNotes("");
      setState("saved");
      router.refresh();
    } catch {
      setState("error");
      setError("Not saved — check your connection and try again.");
    }
  }

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-charcoal/10 p-3.5">
      <label className="flex w-fit items-center gap-2 text-sm font-medium text-charcoal">
        <input
          type="checkbox"
          className="h-4 w-4 accent-charcoal"
          checked={flagged}
          onChange={(e) => {
            setFlagged(e.target.checked);
            setState("idle");
          }}
        />
        <FlagIcon className="h-4 w-4 text-status-action" />
        Flag this criterion for attention
      </label>
      {flagged && (
        <div>
          <label htmlFor={`${uid}-flag-notes`} className="mb-1.5 block text-sm font-medium text-charcoal">
            What needs attention
          </label>
          <textarea
            id={`${uid}-flag-notes`}
            className="input min-h-[70px]"
            value={notes}
            onChange={(e) => {
              setNotes(e.target.value);
              setState("idle");
            }}
          />
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {dirty && state !== "saving" ? (
          <span className="inline-flex items-center gap-1.5 text-sm text-charcoal">
            <span aria-hidden="true" className="h-2 w-2 rounded-full bg-status-attention" />
            Unsaved changes
          </span>
        ) : (
          <InlineSaveStatus state={state} error={error} />
        )}
        <button type="button" className="btn-secondary" onClick={save} disabled={!dirty || state === "saving"}>
          {state === "saving" ? "Saving…" : "Save flag"}
        </button>
      </div>
      {state === "error" && dirty && <p className="text-sm font-medium text-status-action">{error}</p>}
    </div>
  );
}
