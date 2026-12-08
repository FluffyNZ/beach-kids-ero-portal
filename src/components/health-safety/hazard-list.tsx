"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/ui/modal";
import { PlusIcon } from "@/components/icons";
import { cn } from "@/lib/utils";
import { addHazardFromCheck, completeHazardFollowUp, deleteHazardEntry, reopenHazard, updateHazardDetails } from "@/lib/actions/health-safety";
import { nzStamp, shortDay, type RiskLevel } from "@/lib/health-safety/dates";
import { hazardDateLabel, statusReviewText, statusReviewWord } from "@/lib/health-safety/hazard-labels";
import type { HazardView } from "@/lib/data/health-safety";
import { RiskTag, Tag } from "./hs-ui";

type Draft = { description: string; risk: RiskLevel; owner: string; dueDate: string };
const EMPTY: Draft = { description: "", risk: "low", owner: "", dueDate: "" };

function HazardFields({ draft, setDraft, schemaReady, idPrefix }: { draft: Draft; setDraft: (d: Draft) => void; schemaReady: boolean; idPrefix: string }) {
  return (
    <div className="flex flex-col gap-3">
      <div>
        <label className="label" htmlFor={`${idPrefix}-desc`}>
          Hazard and where it is
        </label>
        <textarea
          id={`${idPrefix}-desc`}
          rows={3}
          className="input"
          placeholder="e.g. Loose paving stone by the side gate"
          value={draft.description}
          onChange={(e) => setDraft({ ...draft, description: e.target.value })}
        />
      </div>
      <fieldset>
        <legend className="label">Risk</legend>
        <div className="grid grid-cols-3 gap-2">
          {(["low", "medium", "high"] as RiskLevel[]).map((r) => (
            <label
              key={r}
              className={cn(
                "flex min-h-[44px] cursor-pointer items-center justify-center rounded-xl border text-sm font-medium text-charcoal",
                draft.risk === r ? "border-charcoal bg-lilac-100" : "border-charcoal/15 bg-white"
              )}
            >
              <input type="radio" name={`${idPrefix}-risk`} value={r} checked={draft.risk === r} onChange={() => setDraft({ ...draft, risk: r })} className="sr-only" />
              {r === "low" ? "Low" : r === "medium" ? "Medium" : "High"}
            </label>
          ))}
        </div>
      </fieldset>
      {schemaReady && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor={`${idPrefix}-owner`}>
              Owner (optional)
            </label>
            <input id={`${idPrefix}-owner`} className="input" placeholder="Who will follow it up" value={draft.owner} onChange={(e) => setDraft({ ...draft, owner: e.target.value })} />
          </div>
          <div>
            <label className="label" htmlFor={`${idPrefix}-due`}>
              Due date (optional)
            </label>
            <input id={`${idPrefix}-due`} type="date" className="input" value={draft.dueDate} onChange={(e) => setDraft({ ...draft, dueDate: e.target.value })} />
          </div>
        </div>
      )}
    </div>
  );
}

/** Hazards found during a check, with their follow-up. Completing a
 * follow-up updates only the hazard — the check it was found on is left
 * exactly as recorded. */
export function HazardList({
  hazards,
  today,
  schemaReady,
  addTo,
  emptyText,
  onChanged,
}: {
  hazards: HazardView[];
  today: string;
  schemaReady: boolean;
  addTo?: { roomId: string; date: string } | null;
  emptyText: string;
  onChanged?: (message: string) => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<HazardView | null>(null);
  const [completing, setCompleting] = useState<HazardView | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [actionText, setActionText] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function run(task: () => Promise<{ success: boolean; error?: string }>, after: () => void, message: string) {
    setError(null);
    startTransition(async () => {
      const result = await task();
      if (!result.success) {
        setError((result as { error: string }).error);
        return;
      }
      after();
      onChanged?.(message);
      router.refresh();
    });
  }

  const closeAll = () => {
    setAdding(false);
    setEditing(null);
    setCompleting(null);
    setConfirmDelete(false);
    setError(null);
  };

  return (
    <div className="flex flex-col gap-2.5">
      {hazards.length === 0 && <p className="text-sm text-charcoal/70">{emptyText}</p>}
      {hazards.length > 0 && (
        <ul aria-label="Hazards" className="flex flex-col gap-2">
          {hazards.map((h) => (
            <li key={h.id} id={`hazard-${h.id}`} data-hazard={h.description} className="scroll-mt-24 rounded-xl border border-charcoal/10 bg-white p-3.5 target:border-lilac-400 target:ring-2 target:ring-lilac-200">
              <div className="flex flex-wrap gap-1.5">
                <Tag tone={h.resolved ? "ready" : "action"}>{h.resolved ? "Resolved" : "Open"}</Tag>
                <RiskTag risk={h.risk} />
                {statusReviewWord(h) && <Tag tone="attention">{statusReviewText(statusReviewWord(h)!)}</Tag>}
                {!h.resolved && h.dueDate && <Tag tone={h.dueDate < today ? "action" : "neutral"}>{h.dueDate < today ? `Overdue · due ${shortDay(h.dueDate, today)}` : `Due ${shortDay(h.dueDate, today)}`}</Tag>}
              </div>
              <p className="mt-2 break-words text-sm font-medium text-charcoal">{h.description}</p>
              <p className="mt-1 text-sm text-charcoal/70">
                {[
                  hazardDateLabel(h, today),
                  schemaReady ? (h.owner ? `Owner: ${h.owner}` : "No owner recorded") : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              {h.resolved && (
                <p className="mt-1 text-sm text-charcoal">
                  <span className="font-medium">Follow-up completed{h.resolvedAt ? ` ${nzStamp(h.resolvedAt)}` : ""}.</span>
                  {h.actionTaken ? ` ${h.actionTaken}` : ""}
                </p>
              )}
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                {!h.resolved ? (
                  <button
                    type="button"
                    className="btn-secondary min-h-[40px]"
                    onClick={() => {
                      closeAll();
                      setActionText("");
                      setCompleting(h);
                    }}
                  >
                    Complete follow-up
                  </button>
                ) : (
                  <button type="button" disabled={pending} className="btn-ghost min-h-[40px]" onClick={() => run(() => reopenHazard(h.id), () => {}, "Hazard reopened.")}>
                    Reopen
                  </button>
                )}
                <button
                  type="button"
                  className="btn-ghost min-h-[40px]"
                  onClick={() => {
                    closeAll();
                    setDraft({ description: h.description, risk: h.risk, owner: h.owner ?? "", dueDate: h.dueDate ?? "" });
                    setEditing(h);
                  }}
                >
                  Edit
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {addTo && (
        <button
          type="button"
          className="btn-secondary min-h-[44px] self-start"
          onClick={() => {
            closeAll();
            setDraft(EMPTY);
            setAdding(true);
          }}
        >
          <PlusIcon className="h-4 w-4" /> Record a hazard
        </button>
      )}

      <Modal open={adding} onClose={closeAll} title="Record a hazard">
        <div className="flex flex-col gap-4">
          <p className="text-sm text-charcoal/70">It&apos;s saved straight away and stays open until its follow-up is completed. It doesn&apos;t change the room&apos;s check.</p>
          <HazardFields draft={draft} setDraft={setDraft} schemaReady={schemaReady} idPrefix="new-hazard" />
          {error && <p role="alert" className="text-sm text-status-action">{error}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={closeAll}>
              Cancel
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={pending}
              onClick={() =>
                addTo &&
                run(
                  () => addHazardFromCheck(addTo.roomId, addTo.date, { description: draft.description, risk: draft.risk, owner: draft.owner || null, dueDate: draft.dueDate || null }),
                  closeAll,
                  "Hazard recorded. It stays open until its follow-up is completed."
                )
              }
            >
              {pending ? "Saving…" : "Save hazard"}
            </button>
          </div>
        </div>
      </Modal>

      <Modal open={Boolean(editing)} onClose={closeAll} title="Edit hazard">
        {editing && (
          <div className="flex flex-col gap-4">
            <HazardFields draft={draft} setDraft={setDraft} schemaReady={schemaReady} idPrefix="edit-hazard" />
            {error && <p role="alert" className="text-sm text-status-action">{error}</p>}
            {confirmDelete ? (
              <div className="rounded-xl bg-status-actionBg px-3.5 py-3">
                <p className="text-sm text-charcoal">Delete this hazard? Only do this if it was recorded by mistake. It can&apos;t be undone.</p>
                <div className="mt-2 flex flex-wrap justify-end gap-2">
                  <button type="button" className="btn-secondary" onClick={() => setConfirmDelete(false)}>
                    Keep it
                  </button>
                  <button type="button" className="btn-danger" disabled={pending} onClick={() => run(() => deleteHazardEntry(editing.id), closeAll, "Hazard deleted.")}>
                    Delete hazard
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button type="button" className="text-sm font-medium text-status-action underline-offset-4 hover:underline" onClick={() => setConfirmDelete(true)}>
                  Recorded by mistake?
                </button>
                <div className="flex gap-2">
                  <button type="button" className="btn-secondary" onClick={closeAll}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={pending}
                    onClick={() =>
                      run(
                        () => updateHazardDetails(editing.id, { description: draft.description, risk: draft.risk, owner: draft.owner || null, dueDate: draft.dueDate || null }),
                        closeAll,
                        "Hazard updated."
                      )
                    }
                  >
                    {pending ? "Saving…" : "Save changes"}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>

      <Modal open={Boolean(completing)} onClose={closeAll} title="Complete follow-up">
        {completing && (
          <div className="flex flex-col gap-4">
            <p className="break-words text-sm font-medium text-charcoal">{completing.description}</p>
            <div>
              <label className="label" htmlFor="follow-up-action">
                What was done to make it safe?
              </label>
              <textarea id="follow-up-action" rows={3} className="input" value={actionText} onChange={(e) => setActionText(e.target.value)} />
              {!schemaReady && <p className="mt-1 text-xs text-charcoal/60">This note is kept once database update 0070 has been run.</p>}
            </div>
            <p className="text-sm text-charcoal/70">The hazard is marked resolved. The check it was found on stays as it was recorded.</p>
            {error && <p role="alert" className="text-sm text-status-action">{error}</p>}
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className="btn-secondary" onClick={closeAll}>
                Cancel
              </button>
              <button type="button" className="btn-primary" disabled={pending} onClick={() => run(() => completeHazardFollowUp(completing.id, actionText), closeAll, "Follow-up completed. The hazard is resolved.")}>
                {pending ? "Saving…" : "Mark resolved"}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
