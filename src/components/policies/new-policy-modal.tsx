"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/ui/modal";
import { POLICY_CATEGORIES, REVIEW_CYCLE_LABEL } from "@/lib/constants";
import { createPolicy } from "@/lib/actions/policies";

/** Creates a policy with its first document as a draft (it isn't approved until someone approves it). */
export function NewPolicyModal({ open, onClose, ownerSupported = false }: { open: boolean; onClose: () => void; ownerSupported?: boolean }) {
  const router = useRouter();
  const uid = useId();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (saving) return;
    setError(null);
    setSaving(true);
    try {
      const result = await createPolicy(new FormData(e.currentTarget));
      if (!result.success) {
        setError(result.error);
        return;
      }
      onClose();
      router.push(`/policies/${result.policyId}`);
    } catch {
      setError("The policy couldn’t be created. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  const label = "mb-1.5 block text-sm font-medium text-charcoal";
  return (
    <Modal open={open} onClose={onClose} title="New policy">
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div>
          <label className={label} htmlFor={`${uid}-title`}>
            Policy title
          </label>
          <input id={`${uid}-title`} name="title" type="text" required maxLength={200} className="input" placeholder="e.g. Health and Safety Policy" />
        </div>
        {ownerSupported && (
          <div>
            <label className={label} htmlFor={`${uid}-owner`}>
              Owner (optional)
            </label>
            <input id={`${uid}-owner`} name="owner" type="text" maxLength={120} className="input" placeholder="Who looks after this policy" />
          </div>
        )}
        <div>
          <label className={label} htmlFor={`${uid}-category`}>
            Category
          </label>
          <select id={`${uid}-category`} name="category" className="input">
            <option value="">Select a category…</option>
            {POLICY_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={label} htmlFor={`${uid}-description`}>
            Description
          </label>
          <textarea id={`${uid}-description`} name="description" className="input min-h-[60px]" placeholder="What this policy covers" />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className={label} htmlFor={`${uid}-cycle`}>
              Review cycle
            </label>
            <select id={`${uid}-cycle`} name="review_cycle" className="input">
              <option value="">Not set</option>
              {Object.entries(REVIEW_CYCLE_LABEL).map(([value, l]) => (
                <option key={value} value={value}>
                  {l}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={label} htmlFor={`${uid}-next`}>
              Next review date
            </label>
            <input id={`${uid}-next`} name="next_review_date" type="date" className="input" />
          </div>
        </div>
        <div>
          <label className={label} htmlFor={`${uid}-file`}>
            First version (document)
          </label>
          <input
            id={`${uid}-file`}
            name="file"
            type="file"
            required
            accept=".pdf,.doc,.docx,.png,.jpg,.jpeg"
            className="input file:mr-3 file:rounded-lg file:border-0 file:bg-lilac-100 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-lilac-700"
          />
          <p className="mt-1 text-xs text-charcoal/60">
            PDF, Word or image. Up to 50MB. This becomes version 1 — approve it once you&apos;re ready for it to go live.
          </p>
        </div>
        {error && (
          <p role="alert" className="rounded-xl bg-status-actionBg px-3.5 py-2.5 text-sm text-charcoal">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2 border-t border-charcoal/10 pt-4">
          <button type="button" onClick={onClose} className="btn-secondary">
            Cancel
          </button>
          <button type="submit" disabled={saving} className="btn-primary">
            {saving ? "Creating…" : "Create policy"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
