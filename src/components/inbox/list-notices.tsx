"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useInboxUpdate } from "@/components/inbox/inbox-live";
import { undoTrash } from "@/lib/actions/inbox";

/** After Move to Trash: "Moved to Trash · Undo". Undo puts the messages
 * back where they were. */
export function TrashedNotice({ undoId }: { undoId: string }) {
  const router = useRouter();
  const updateInbox = useInboxUpdate();
  const [pending, start] = useTransition();
  const [state, setState] = useState<"trashed" | "restored" | "error">("trashed");
  const [error, setError] = useState<string | null>(null);
  if (state === "restored") {
    return (
      <p role="status" className="rounded-xl bg-status-readyBg px-4 py-3 text-sm text-charcoal" data-undo-done>
        Restored to the Inbox.
      </p>
    );
  }
  return (
    <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-charcoal px-4 py-3 text-sm text-white" data-trashed-notice>
      <span>{state === "error" ? error : "Conversation moved to Trash. Gmail empties Trash after 30 days."}</span>
      <button
        type="button"
        className="rounded-lg px-2 py-1 font-semibold text-lilac-200 underline-offset-4 hover:underline disabled:opacity-60"
        disabled={pending}
        data-undo
        onClick={() =>
          start(async () => {
            const res = await undoTrash(undoId);
            if (!res.success) {
              setError(res.error);
              setState("error");
              return;
            }
            updateInbox(res.status);
            setState("restored");
            router.replace("/email/inbox?done=restored");
            router.refresh();
          })
        }
      >
        {pending ? "Undoing…" : "Undo"}
      </button>
    </div>
  );
}
