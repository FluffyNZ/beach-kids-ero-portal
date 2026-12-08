"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { updateReviewInfo } from "@/lib/actions/criteria";
import { shortDate } from "@/lib/checklist/attention";
import { InlineSaveStatus, useUnsavedChanges } from "./unsaved-guard";

/** Last reviewed / next review. Saved with the button; unsaved changes are shown and guarded. */
export function ReviewInfoPanel({
  criterionId,
  criterionCode,
  lastReviewedAt,
  nextReviewDate,
  reviewedByName,
  todayNz,
}: {
  criterionId: string;
  criterionCode: string;
  lastReviewedAt: string | null;
  nextReviewDate: string | null;
  reviewedByName: string | null;
  todayNz: string;
}) {
  const uid = useId();
  const router = useRouter();
  const [saved, setSaved] = useState({ last: lastReviewedAt ?? "", next: nextReviewDate ?? "" });
  const [last, setLast] = useState(lastReviewedAt ?? "");
  const [next, setNext] = useState(nextReviewDate ?? "");
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const dirty = last !== saved.last || next !== saved.next;
  const overdue = Boolean(saved.next && saved.next < todayNz);

  useUnsavedChanges(`${uid}-review`, "Review dates", dirty);

  async function save() {
    setState("saving");
    setError(null);
    try {
      const res = await updateReviewInfo(criterionId, criterionCode, { last_reviewed_at: last || null, next_review_date: next || null });
      if (!res.success) {
        setState("error");
        setError(res.error);
        return;
      }
      setSaved({ last, next });
      setState("saved");
      router.refresh();
    } catch {
      setState("error");
      setError("Not saved — check your connection and try again.");
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {overdue && (
        <p className="rounded-xl bg-status-actionBg px-3.5 py-2.5 text-sm font-medium text-charcoal">
          Review overdue — it was due {shortDate(saved.next, todayNz)}.
        </p>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor={`${uid}-last`} className="mb-1.5 block text-sm font-medium text-charcoal">
            Last reviewed
          </label>
          <input
            id={`${uid}-last`}
            type="date"
            className="input"
            max={todayNz}
            value={last}
            onChange={(e) => {
              setLast(e.target.value);
              setState("idle");
            }}
          />
        </div>
        <div>
          <label htmlFor={`${uid}-next`} className="mb-1.5 block text-sm font-medium text-charcoal">
            Next review
          </label>
          <input
            id={`${uid}-next`}
            type="date"
            className="input"
            value={next}
            onChange={(e) => {
              setNext(e.target.value);
              setState("idle");
            }}
          />
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-col">
          {dirty && state !== "saving" ? (
            <span className="inline-flex items-center gap-1.5 text-sm text-charcoal">
              <span aria-hidden="true" className="h-2 w-2 rounded-full bg-status-attention" />
              Unsaved changes
            </span>
          ) : (
            <InlineSaveStatus state={state} error={error} />
          )}
          {state === "error" && dirty && <span className="text-sm font-medium text-status-action">{error}</span>}
          {!dirty && state !== "saved" && (
            <span className="text-xs text-charcoal/60">{reviewedByName ? `Last updated by ${reviewedByName}` : "No review recorded yet"}</span>
          )}
        </div>
        <button type="button" className="btn-secondary" onClick={save} disabled={!dirty || state === "saving"}>
          {state === "saving" ? "Saving…" : "Save review dates"}
        </button>
      </div>
    </div>
  );
}
