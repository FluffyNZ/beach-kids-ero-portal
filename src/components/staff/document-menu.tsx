"use client";

import { useEffect, useId, useRef, useState } from "react";
import { getSignedUrlForStaffDocument } from "@/lib/actions/staff";

/** Three dots in a row (the shared MoreIcon is a grid of squares). */
function DotsIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <circle cx="5" cy="12" r="1.8" fill="currentColor" />
      <circle cx="12" cy="12" r="1.8" fill="currentColor" />
      <circle cx="19" cy="12" r="1.8" fill="currentColor" />
    </svg>
  );
}

export type DocumentMenuAction = "rename" | "category" | "details" | "version" | "remove";

/** The three-dot menu beside one stored staff document. Preview and Download
 * ask the server for a short-lived link (it decides whether this login may
 * open the file); everything else is handed back to the row. */
export function DocumentMenu({
  storagePath,
  name,
  canEdit,
  onChoose,
}: {
  storagePath: string;
  name: string;
  canEdit: boolean;
  onChoose: (action: DocumentMenuAction) => void;
}) {
  const menuId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    menuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const items = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []);
        const idx = items.indexOf(document.activeElement as HTMLButtonElement);
        const next = e.key === "ArrowDown" ? (idx + 1) % items.length : (idx - 1 + items.length) % items.length;
        items[next]?.focus();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  async function openFile(download: boolean) {
    setOpen(false);
    setError(null);
    setBusy(true);
    try {
      const url = await getSignedUrlForStaffDocument(storagePath, download);
      if (url) window.open(url, "_blank", "noopener,noreferrer");
      else setError("This file couldn't be opened.");
    } catch {
      setError("This file couldn't be opened.");
    } finally {
      setBusy(false);
    }
  }

  function choose(a: DocumentMenuAction) {
    setOpen(false);
    onChoose(a);
  }

  const item = "flex w-full items-start rounded-lg px-3 py-2 text-left text-sm text-charcoal transition-colors hover:bg-lilac-50 focus:bg-lilac-50 focus:outline-none";

  return (
    <div className="relative flex shrink-0 flex-col items-end" data-doc-menu>
      <button
        ref={buttonRef}
        type="button"
        className="inline-flex items-center rounded-lg px-2 py-1.5 text-charcoal transition-colors hover:bg-charcoal/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal disabled:opacity-60"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        disabled={busy}
        onClick={() => setOpen((o) => !o)}
      >
        <DotsIcon className="h-5 w-5" />
        <span className="sr-only">Actions for {name}</span>
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} aria-hidden="true" />
          <div
            ref={menuRef}
            id={menuId}
            role="menu"
            aria-label={`Actions for ${name}`}
            className="absolute right-0 top-full z-40 mt-1 w-56 max-w-[calc(100vw-2rem)] rounded-xl border border-charcoal/10 bg-white p-1.5 shadow-cardHover"
          >
            <button type="button" role="menuitem" className={item} onClick={() => openFile(false)}>
              Preview
            </button>
            <button type="button" role="menuitem" className={item} onClick={() => openFile(true)}>
              Download
            </button>
            {canEdit && (
              <>
                <div className="my-1 border-t border-charcoal/10" role="separator" />
                <button type="button" role="menuitem" className={item} onClick={() => choose("rename")}>
                  Rename
                </button>
                <button type="button" role="menuitem" className={item} onClick={() => choose("category")}>
                  Change category
                </button>
                <button type="button" role="menuitem" className={item} onClick={() => choose("details")}>
                  Edit document details
                </button>
                <button type="button" role="menuitem" className={item} onClick={() => choose("version")}>
                  Upload new version
                </button>
                <div className="my-1 border-t border-charcoal/10" role="separator" />
                <button
                  type="button"
                  role="menuitem"
                  className={`${item} hover:bg-status-actionBg focus:bg-status-actionBg`}
                  onClick={() => choose("remove")}
                >
                  Remove
                </button>
              </>
            )}
          </div>
        </>
      )}
      {busy && <p className="text-xs text-charcoal/70">Opening…</p>}
      {error && (
        <p role="alert" className="text-xs text-charcoal">
          {error}
        </p>
      )}
    </div>
  );
}
