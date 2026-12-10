"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { selectXeroOrganisation } from "@/lib/actions/xero";

type Org = { tenantId: string; tenantName: string };

/** Which connected Xero organisation Earlydesk reads from. Shown when the
 * Xero login has connected more than one and none is chosen yet, or when
 * changing it. */
export function XeroOrganisationPicker({ options, currentId, cancelHref }: { options: Org[]; currentId: string | null; cancelHref?: string }) {
  const router = useRouter();
  const [tenantId, setTenantId] = useState(currentId && options.some((o) => o.tenantId === currentId) ? currentId : "");
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  if (options.length === 0) {
    return <p className="text-sm text-status-action">Xero didn&apos;t return any organisations for this connection. Disconnect and connect again.</p>;
  }

  function save() {
    if (!tenantId) return setError("Choose an organisation first.");
    setError(null);
    startTransition(async () => {
      const res = await selectXeroOrganisation(tenantId);
      if (!res.ok) return setError(res.error);
      router.replace("/finances/xero");
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-3" data-org-picker>
      <div>
        <label className="label" htmlFor="xero-org">
          Which Xero organisation are parent fees in?
        </label>
        <select id="xero-org" className="input" value={tenantId} onChange={(e) => setTenantId(e.target.value)}>
          <option value="" disabled>
            Choose an organisation…
          </option>
          {options.map((o) => (
            <option key={o.tenantId} value={o.tenantId}>
              {o.tenantName}
            </option>
          ))}
        </select>
        <p className="mt-1 text-xs text-charcoal/60">
          Your Xero login has connected {options.length} organisations. Earlydesk only reads from the one you choose. You&apos;ll pick its bank
          account next.
        </p>
      </div>
      {error && <p className="rounded-lg bg-status-actionBg px-3 py-2 text-xs text-status-action">{error}</p>}
      <div className="flex justify-end gap-2">
        {cancelHref && (
          <a href={cancelHref} className="btn-ghost">
            Cancel
          </a>
        )}
        <button type="button" onClick={save} disabled={pending || !tenantId} className="btn-primary">
          {pending ? "Saving…" : "Use this organisation"}
        </button>
      </div>
    </div>
  );
}
