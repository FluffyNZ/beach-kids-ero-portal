"use client";

import { useState, useTransition } from "react";
import { rebuildSafetyCheckPdf } from "@/lib/actions/safety-checks";

/** On a completed checklist: rebuild its signed PDF from the saved answers (replaces the file in place). */
export function RebuildSafetyPdf({ staffId, checkId }: { staffId: string; checkId: string }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-3" data-safety-rebuild>
      <button
        type="button"
        className="btn-secondary min-h-[44px]"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const res = await rebuildSafetyCheckPdf({ staffId, checkId });
            setMsg(res.ok ? { ok: true, text: "The PDF has been rebuilt and replaced on the profile." } : { ok: false, text: res.error });
          })
        }
        data-safety-rebuild-button
      >
        {pending ? "Rebuilding…" : "Rebuild PDF"}
      </button>
      {msg && (
        <span role={msg.ok ? "status" : "alert"} className={msg.ok ? "text-sm text-charcoal" : "text-sm text-status-action"} data-safety-rebuild-msg>
          {msg.text}
        </span>
      )}
    </div>
  );
}
