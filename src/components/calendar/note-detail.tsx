"use client";

import { useState } from "react";
import { Drawer } from "@/components/ui/drawer";
import { NoteIcon } from "@/components/calendar/calendar-item-ui";
import { deleteCentreNote } from "@/lib/actions/calendar";
import { longDate } from "@/lib/calendar/dates";
import type { CalendarItem } from "@/lib/calendar/types";

const stampFmt = new Intl.DateTimeFormat("en-NZ", { timeZone: "Pacific/Auckland", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

/** One Calendar note: the text, its date and who added it, with Edit and
 * Delete. Deleting asks first. */
export function NoteDetail({
  item,
  onClose,
  onEdit,
  onChanged,
}: {
  item: CalendarItem;
  onClose: () => void;
  onEdit: (item: CalendarItem) => void;
  onChanged: (message: string) => void;
}) {
  const note = item.centreNote!;
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const footer = (
    <div className="flex flex-col gap-3">
      {error && (
        <p role="alert" className="rounded-xl bg-status-actionBg px-3.5 py-2.5 text-sm text-charcoal">
          {error}
        </p>
      )}
      {confirmDelete ? (
        <div className="flex flex-col gap-2 rounded-xl border border-status-action/30 bg-status-actionBg p-3.5 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-charcoal">Delete this note? This can&apos;t be undone.</p>
          <div className="flex gap-2">
            <button type="button" className="btn-ghost" onClick={() => setConfirmDelete(false)}>
              Keep it
            </button>
            <button
              type="button"
              className="btn-danger"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError(null);
                const res = await deleteCentreNote(note.id);
                setBusy(false);
                if (!res.success) setError(res.error);
                else onChanged(`Deleted the note for ${longDate(note.note_date)}.`);
              }}
            >
              {busy ? "Deleting…" : "Delete"}
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button type="button" className="btn-primary" onClick={() => onEdit(item)}>
            Edit note
          </button>
          <button type="button" className="btn-ghost text-charcoal/80" onClick={() => setConfirmDelete(true)}>
            Delete note
          </button>
        </div>
      )}
    </div>
  );

  return (
    <Drawer open onRequestClose={onClose} title="Note" description={longDate(note.note_date)} footer={footer}>
      <div className="flex flex-col gap-4" data-note-detail={note.id}>
        <div className="flex gap-3 rounded-xl border-l-[3px] border-l-yellow-500 bg-yellow-50 p-3.5">
          <NoteIcon className="mt-0.5 h-4 w-4 shrink-0 text-yellow-700" />
          <p className="whitespace-pre-line break-words text-sm text-charcoal">{note.body}</p>
        </div>
        <p className="text-sm text-charcoal/70">
          {item.detail ? `${item.detail} · ` : ""}
          {stampFmt.format(new Date(note.created_at))}
          {note.updated_at !== note.created_at ? ` · edited ${stampFmt.format(new Date(note.updated_at))}` : ""}
        </p>
        <p className="text-sm text-charcoal/70">Internal note for staff. It isn&apos;t sent to anyone and doesn&apos;t appear in Marketing.</p>
      </div>
    </Drawer>
  );
}
