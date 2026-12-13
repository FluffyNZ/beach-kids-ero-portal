"use client";

import { useRef, useState } from "react";

export type CopyRow = { key: string; label: string; shown: string; copied: string; mono?: boolean };

/** Bank details with a Copy button beside each one. Copying is only a
 * convenience: every value is also plain text that can be selected by hand,
 * and copying is never treated as a sign that anything was paid. */
export function CopyDetails({ rows }: { rows: CopyRow[] }) {
  const [done, setDone] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  async function copy(row: CopyRow) {
    setFailed(null);
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(row.copied);
      else {
        // Older browsers: copy through a temporary text box.
        const el = document.createElement("textarea");
        el.value = row.copied;
        el.setAttribute("readonly", "");
        el.style.position = "fixed";
        el.style.opacity = "0";
        document.body.appendChild(el);
        el.select();
        const ok = document.execCommand("copy");
        document.body.removeChild(el);
        if (!ok) throw new Error("copy failed");
      }
      setDone(row.key);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setDone(null), 2500);
    } catch {
      setDone(null);
      setFailed(row.key);
    }
  }

  return (
    <div className="flex flex-col">
      <ul className="divide-y divide-[#dce7e6] border-y border-[#dce7e6]" data-copy-rows>
        {rows.map((row) => (
          <li key={row.key} className="flex items-center justify-between gap-3 py-3" data-copy-row={row.key}>
            <div className="min-w-0">
              <p className="text-sm text-[#486170]">{row.label}</p>
              <p className={`select-all break-words text-lg font-bold text-[#153849] ${row.mono ? "font-mono tracking-tight" : ""}`} data-copy-value>
                {row.shown}
              </p>
            </div>
            <button
              type="button"
              onClick={() => copy(row)}
              data-copy={row.key}
              aria-label={`Copy ${row.label.toLowerCase()}`}
              className={`min-h-[44px] shrink-0 rounded-lg border px-4 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#006964] focus-visible:ring-offset-2 ${
                done === row.key ? "border-[#006964] bg-[#006964] text-white" : "border-[#006964] bg-white text-[#006964] hover:bg-[#eef4f3]"
              }`}
            >
              {done === row.key ? "Copied ✓" : "Copy"}
            </button>
          </li>
        ))}
      </ul>
      <p role="status" aria-live="polite" className="mt-2 min-h-[1.5rem] text-sm text-[#274553]" data-copy-status>
        {done ? `${rows.find((r) => r.key === done)?.label} copied.` : failed ? "Couldn’t copy on this device. Press and hold the text to copy it." : ""}
      </p>
    </div>
  );
}
