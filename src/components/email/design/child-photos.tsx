"use client";

import { useEffect, useState } from "react";
import { Modal } from "@/components/ui/modal";
import { childPhotoChoices, type ChildPhotoChoice } from "@/lib/actions/email-design";
import type { Photo } from "@/lib/email-design/model";

/** Photos from ONE child's record (their profile photo and learning
 * stories), loaded only when shown, for the child the email is about.
 * The chosen photo is copied into the email like an upload, so the record
 * itself never changes. Used on its own, or as a tab of "Choose from
 * Photos" (stage 4). */
export function ChildRecordPhotos({
  child,
  onCancel,
  onChosen,
  onBusy,
}: {
  child: { id: string; name: string };
  onCancel?: () => void;
  onChosen: (photo: Blob, people: Photo["people"]) => void | Promise<void>;
  onBusy?: (busy: boolean) => void;
}) {
  const [state, setState] = useState<{ loading: boolean; error: string | null; photos: ChildPhotoChoice[] }>({ loading: true, error: null, photos: [] });
  const [busy, setBusyState] = useState<string | null>(null);
  const setBusy = (v: string | null) => {
    setBusyState(v);
    onBusy?.(v !== null);
  };

  useEffect(() => {
    let live = true;
    childPhotoChoices(child.id).then((res) => {
      if (!live) return;
      setState(res.success ? { loading: false, error: null, photos: res.photos } : { loading: false, error: res.error, photos: [] });
    });
    return () => {
      live = false;
    };
  }, [child.id]);

  async function choose(p: ChildPhotoChoice) {
    setBusy(p.id);
    try {
      const res = await fetch(p.url);
      if (!res.ok) throw new Error("That photo couldn't be opened. Try again.");
      const blob = await res.blob();
      // The profile photo is just this child. A learning story photo may
      // show others too, so it's left for you to check.
      await onChosen(blob, p.source === "profile" ? { status: "tagged", childIds: [child.id] } : { status: "unknown" });
    } catch (e) {
      setState((s) => ({ ...s, error: e instanceof Error ? e.message : "That photo couldn't be opened." }));
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-col gap-3 text-sm text-charcoal" data-child-photo-dialog>
      <p className="text-charcoal/70">From {child.name}&apos;s profile and learning stories. Choosing one adds a copy to this email only.</p>
      {state.loading && <p>Loading…</p>}
      {state.error && (
        <p role="alert" className="rounded-xl border border-status-action/40 bg-status-actionBg px-3 py-2">
          {state.error}
        </p>
      )}
      {!state.loading && !state.error && state.photos.length === 0 && <p className="rounded-xl bg-sand-100 px-3 py-2">There are no photos on {child.name}&apos;s record yet. Upload one from your computer or phone instead.</p>}
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {state.photos.map((p) => (
          <li key={p.id}>
            <button type="button" className="group relative block w-full overflow-hidden rounded-xl ring-1 ring-charcoal/10 hover:ring-2 hover:ring-lilac-500 disabled:opacity-50" disabled={busy !== null} onClick={() => void choose(p)} data-child-photo={p.source}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.url} alt={p.label} className="aspect-[3/4] w-full object-cover" />
              <span className="absolute inset-x-0 bottom-0 truncate bg-white/90 px-2 py-1 text-left text-xs">{busy === p.id ? "Adding…" : p.label}</span>
            </button>
          </li>
        ))}
      </ul>
      {onCancel && (
        <div className="flex justify-end">
          <button type="button" className="btn-secondary" disabled={busy !== null} onClick={onCancel}>
            Cancel
          </button>
        </div>
      )}
    </div>
  );
}

/** The record photos on their own (logins without Photos). */
export function ChildPhotoDialog({
  child,
  onClose,
  onChosen,
}: {
  child: { id: string; name: string };
  onClose: () => void;
  onChosen: (photo: Blob, people: Photo["people"]) => void | Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Modal open onClose={() => (busy ? undefined : onClose())} title={`${child.name}'s photos`} size="lg">
      <ChildRecordPhotos child={child} onCancel={onClose} onChosen={onChosen} onBusy={setBusy} />
    </Modal>
  );
}
