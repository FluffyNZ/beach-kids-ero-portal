"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/ui/modal";

type Registry = { set: (id: string, label: string | null) => void };

const UnsavedContext = createContext<Registry | null>(null);

/**
 * Warns before leaving a page with unsaved changes: the browser's own
 * prompt for refresh/close, and a short confirmation for links inside
 * Earlydesk. Forms register what's unsaved with `useUnsavedChanges`.
 */
export function UnsavedGuard({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const dirty = useRef(new Map<string, string>());
  const [pending, setPending] = useState<{ href: string; labels: string[] } | null>(null);

  const set = useCallback((id: string, label: string | null) => {
    if (label) dirty.current.set(id, label);
    else dirty.current.delete(id);
  }, []);
  const registry = useMemo(() => ({ set }), [set]);

  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (dirty.current.size === 0) return;
      e.preventDefault();
      e.returnValue = "";
    };
    const onClick = (e: MouseEvent) => {
      if (dirty.current.size === 0 || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as HTMLElement | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const href = a.getAttribute("href") ?? "";
      if (!href || href.startsWith("#") || /^(mailto|tel):/i.test(href)) return;
      e.preventDefault();
      e.stopPropagation();
      setPending({ href, labels: Array.from(new Set(dirty.current.values())) });
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, []);

  const close = useCallback(() => setPending(null), []);

  return (
    <UnsavedContext.Provider value={registry}>
      {children}
      {pending && (
        <Modal open onClose={close} title="Leave without saving?">
          <div className="flex flex-col gap-4 text-sm text-charcoal">
            <p>These changes haven’t been saved yet:</p>
            <ul className="list-disc pl-5">
              {pending.labels.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
            <div className="flex flex-wrap justify-end gap-2 border-t border-charcoal/10 pt-4">
              <button type="button" className="btn-primary" onClick={close} autoFocus>
                Stay and save
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  const href = pending.href;
                  dirty.current.clear();
                  setPending(null);
                  router.push(href);
                }}
              >
                Leave without saving
              </button>
            </div>
          </div>
        </Modal>
      )}
    </UnsavedContext.Provider>
  );
}

/** Marks a form as having unsaved changes (label shown in the warning) until `dirty` is false. */
export function useUnsavedChanges(id: string, label: string, dirty: boolean) {
  const registry = useContext(UnsavedContext);
  useEffect(() => {
    registry?.set(id, dirty ? label : null);
    return () => registry?.set(id, null);
  }, [registry, id, label, dirty]);
}

/** "Saving…", "Saved" or the error, shown beside an autosaving field. */
export function InlineSaveStatus({ state, error, className }: { state: "idle" | "saving" | "saved" | "error"; error?: string | null; className?: string }) {
  return (
    <span aria-live="polite" className={["inline-flex min-h-[1.25rem] items-center gap-1.5 text-sm", className].filter(Boolean).join(" ")}>
      {state === "saving" && (
        <>
          <span aria-hidden="true" className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-charcoal/20 border-t-charcoal motion-reduce:animate-none" />
          <span className="text-charcoal">Saving…</span>
        </>
      )}
      {state === "saved" && (
        <>
          <svg viewBox="0 0 16 16" className="h-4 w-4 text-status-ready" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M3.5 8.5l3 3 6-7" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span className="text-charcoal">Saved</span>
        </>
      )}
      {state === "error" && <span className="font-medium text-status-action">{error ?? "Not saved"}</span>}
    </span>
  );
}
