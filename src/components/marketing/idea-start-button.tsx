"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { createDraftFromIdea, dismissSuggestion } from "@/lib/actions/marketing";

/** "Start draft" for an idea — creates the draft with only confirmed facts
 * in the caption, then opens it. */
export function IdeaActions({ ideaKey, actionHref, actionLabel, allowDismiss = false }: { ideaKey: string; actionHref?: string; actionLabel?: string; allowDismiss?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<"start" | "dismiss" | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (actionHref) {
    return (
      <Link href={actionHref} className="btn-secondary self-start px-3 py-1.5">
        {actionLabel ?? "Open"}
      </Link>
    );
  }

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="btn-secondary px-3 py-1.5"
          disabled={busy !== null}
          onClick={async () => {
            setBusy("start");
            setError(null);
            const res = await createDraftFromIdea(ideaKey);
            if (res.ok) router.push(`/marketing/posts/${res.id}`);
            else {
              setBusy(null);
              setError(res.error);
            }
          }}
        >
          {busy === "start" ? "Starting…" : "Start draft"}
        </button>
        {allowDismiss && (
          <button
            type="button"
            className="btn-ghost px-3 py-1.5"
            disabled={busy !== null}
            onClick={async () => {
              setBusy("dismiss");
              const res = await dismissSuggestion(ideaKey);
              setBusy(null);
              if (!res.ok) setError(res.error);
              else router.refresh();
            }}
          >
            Not now
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-sm text-charcoal">
          {error}
        </p>
      )}
    </div>
  );
}
