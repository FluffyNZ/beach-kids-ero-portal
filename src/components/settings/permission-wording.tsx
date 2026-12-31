"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { WordingEditor } from "@/components/children/record/permissions-section";
import { questionFor } from "@/lib/children/records";

export function PermissionWordingList({ purposes }: { purposes: any[] }) {
  const router = useRouter();
  const [open, setOpen] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-3" data-permission-wording>
      {notice && <p role="status" className="rounded-xl bg-status-readyBg px-4 py-3 text-sm font-medium text-charcoal">{notice}</p>}
      {purposes.map((p) => (
        <section key={p.key} className="rounded-2xl border border-charcoal/10 bg-white px-4 py-4 sm:px-5" data-wording={p.key}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-charcoal">{questionFor(p.key)}</h2>
              <p className="mt-1 text-sm text-charcoal/80">“{p.enrolment_wording}”</p>
              {!p.wording_confirmed && <p className="mt-1 text-sm font-medium text-status-action">Placeholder: replace with the wording on the enrolment form.</p>}
            </div>
            <button type="button" className="btn-secondary min-h-[44px]" onClick={() => setOpen(open === p.key ? null : p.key)} data-wording-edit={p.key}>{open === p.key ? "Close" : "Edit wording"}</button>
          </div>
          {open === p.key && (
            <WordingEditor
              view={{ purpose: p }}
              onDone={(msg) => {
                setOpen(null);
                setNotice(msg);
                router.refresh();
              }}
            />
          )}
        </section>
      ))}
    </div>
  );
}
