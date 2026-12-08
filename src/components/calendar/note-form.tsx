"use client";

import { useState } from "react";
import { Modal } from "@/components/ui/modal";
import { SaveStatus, useSaveState } from "@/components/ui/save-status";
import { createCentreNote, updateCentreNote } from "@/lib/actions/calendar";
import { NOTE_MAX_LENGTH } from "@/lib/calendar/validate";
import { longDate } from "@/lib/calendar/dates";
import { cn } from "@/lib/utils";
import type { CentreNote } from "@/lib/calendar/types";

/** Add or edit a short internal note on one date. The date is already set
 * (it's the square that was clicked); there's no title, time or location.
 * Cancel closes without saving anything. */
export function NoteForm({
  date,
  editing,
  onClose,
  onSaved,
}: {
  date: string;
  editing: CentreNote | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const save = useSaveState();
  const [body, setBody] = useState(editing?.body ?? "");
  const [problem, setProblem] = useState<string | null>(null);
  const remaining = NOTE_MAX_LENGTH - body.trim().length;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!body.trim()) {
      setProblem("Write the note before saving.");
      save.setState("error");
      return;
    }
    if (remaining < 0) {
      setProblem(`Keep the note to ${NOTE_MAX_LENGTH} characters or fewer.`);
      save.setState("error");
      return;
    }
    setProblem(null);
    const ok = await save.run(async () => {
      const res = editing ? await updateCentreNote(editing.id, body) : await createCentreNote(date, body);
      if (!res.success) throw new Error(res.error);
    });
    if (ok) onSaved(editing ? `Saved the note for ${longDate(date)}.` : `Added a note to ${longDate(date)}.`);
  }

  return (
    <Modal open onClose={onClose} title={editing ? "Edit note" : "Add note"}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4" data-note-form={date}>
        <p className="text-sm text-charcoal">
          <span className="font-medium">{longDate(date)}</span>
        </p>
        <div>
          <label htmlFor="note-body" className="mb-1.5 block text-sm font-medium text-charcoal">
            Note
          </label>
          <textarea
            id="note-body"
            className={cn("input min-h-[96px]", problem && "border-status-action focus:border-status-action")}
            value={body}
            maxLength={NOTE_MAX_LENGTH + 50}
            autoFocus
            placeholder="e.g. Bring spare sunhats for outdoor play."
            aria-invalid={problem ? true : undefined}
            aria-describedby={problem ? "note-body-error" : "note-body-hint"}
            onChange={(e) => {
              setBody(e.target.value);
              setProblem(null);
              save.markDirty();
            }}
          />
          {problem ? (
            <p id="note-body-error" className="mt-1.5 text-sm font-medium text-status-action">
              {problem}
            </p>
          ) : (
            <p id="note-body-hint" className={cn("mt-1.5 text-sm", remaining < 0 ? "font-medium text-status-action" : "text-charcoal/70")}>
              For staff only — notes aren&apos;t sent to anyone or used in Marketing. {remaining >= 0 ? `${remaining} characters left.` : `${-remaining} characters over.`}
            </p>
          )}
        </div>

        {save.error && (
          <p role="alert" className="rounded-xl bg-status-actionBg px-3.5 py-2.5 text-sm text-charcoal">
            {save.error}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-charcoal/10 pt-4">
          <SaveStatus state={save.state} />
          <div className="ml-auto flex gap-2">
            <button type="button" className="btn-secondary whitespace-nowrap" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn-primary whitespace-nowrap" disabled={save.state === "saving"}>
              {editing ? "Save changes" : "Save note"}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
