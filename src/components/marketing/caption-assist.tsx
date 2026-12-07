"use client";

import { useState } from "react";
import { assistCaption, type CaptionAssistMode } from "@/lib/actions/marketing";

/** Optional writing help. It only rewrites what it's given — it never
 * adds activities, dates, availability or offers — and its suggestion is
 * shown for review; nothing replaces the caption until "Use this". */
export function CaptionAssist({ caption, onUse, disabled }: { caption: string; onUse: (text: string) => void; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState<CaptionAssistMode | null>(null);
  const [result, setResult] = useState<{ caption: string; missing: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(mode: CaptionAssistMode) {
    setBusy(mode);
    setError(null);
    setResult(null);
    const res = await assistCaption({ mode, notes, caption });
    setBusy(null);
    if (res.ok) setResult({ caption: res.caption, missing: res.missing });
    else setError(res.error);
  }

  if (!open) {
    return (
      <button type="button" className="btn-ghost self-start px-3 py-1.5" disabled={disabled} onClick={() => setOpen(true)}>
        Writing help
      </button>
    );
  }

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-charcoal/10 bg-canvas p-3.5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium text-charcoal">Writing help</p>
        <button type="button" className="text-sm text-charcoal/70 hover:text-charcoal" onClick={() => setOpen(false)}>
          Close
        </button>
      </div>
      <p className="text-sm text-charcoal/70">Uses only what you give it. Check every suggestion before using it.</p>
      <div>
        <label htmlFor="assist-notes" className="mb-1.5 block text-sm font-medium text-charcoal">
          Notes to draft from
        </label>
        <textarea
          id="assist-notes"
          className="input min-h-[80px]"
          placeholder="What happened, which room, what the children explored — facts only"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-secondary px-3 py-1.5" disabled={busy !== null || !notes.trim()} onClick={() => run("draft")}>
          {busy === "draft" ? "Drafting…" : "Draft from notes"}
        </button>
        {(
          [
            ["shorten", "Shorten"],
            ["warmer", "Warmer"],
            ["professional", "More professional"],
            ["simpler", "Simpler"],
          ] as const
        ).map(([mode, text]) => (
          <button key={mode} type="button" className="btn-ghost px-3 py-1.5" disabled={busy !== null || !caption.trim()} onClick={() => run(mode)}>
            {busy === mode ? "Working…" : text}
          </button>
        ))}
      </div>
      {error && (
        <p role="alert" className="rounded-xl bg-status-actionBg px-3.5 py-2.5 text-sm text-charcoal">
          {error}
        </p>
      )}
      {result && (
        <div className="flex flex-col gap-2 rounded-xl border border-lilac-200 bg-white p-3">
          <p className="whitespace-pre-wrap text-sm text-charcoal">{result.caption}</p>
          {result.missing.length > 0 && (
            <div className="text-sm text-charcoal/80">
              <p className="font-medium text-charcoal">You may want to add:</p>
              <ul className="ml-4 list-disc">
                {result.missing.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            </div>
          )}
          <div className="flex gap-2">
            <button
              type="button"
              className="btn-primary px-3 py-1.5"
              onClick={() => {
                onUse(result.caption);
                setResult(null);
              }}
            >
              Use this caption
            </button>
            <button type="button" className="btn-ghost px-3 py-1.5" onClick={() => setResult(null)}>
              Discard
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
