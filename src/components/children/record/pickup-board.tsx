"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import type { PickupBoardChild } from "@/lib/data/child-records";
import { RESTRICTION_KIND_LABEL, type RestrictionKind } from "@/lib/children/records";

/** Pickup check: find a child, see exactly who may collect them and any
 * instruction staff must follow. No background notes or documents. */
export function PickupBoard({ children }: { children: PickupBoardChild[] }) {
  const [q, setQ] = useState("");
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? children.filter((c) => `${c.full_name} ${c.preferred_name ?? ""}`.toLowerCase().includes(t)) : children;
  }, [q, children]);
  return (
    <div className="flex flex-col gap-3">
      <input type="search" className="input max-w-md" placeholder="Search a child's name" aria-label="Search children" value={q} onChange={(e) => setQ(e.target.value)} />
      <ul className="grid grid-cols-1 gap-3 md:grid-cols-2" aria-label="Children">
        {list.map((c) => (
          <li key={c.id} className={`rounded-2xl border bg-white px-4 py-3 ${c.doNotRelease.length ? "border-2 border-status-action" : "border-charcoal/10"}`} data-pickup-child={c.full_name}>
            <div className="flex items-baseline justify-between gap-2">
              <Link href={`/children/${c.id}`} className="text-base font-semibold text-charcoal underline-offset-4 hover:underline">
                {c.full_name}
                {c.preferred_name && <span className="font-normal text-charcoal/70"> ({c.preferred_name})</span>}
              </Link>
              <span className="text-xs text-charcoal/60">{c.room_name ?? ""}</span>
            </div>
            {c.allergyAlert && <p className="mt-1 text-xs font-semibold text-status-action">Allergy alert — see profile</p>}
            {c.doNotRelease.length > 0 && (
              <ul className="mt-2 flex flex-col gap-1.5" aria-label="Do not release" data-do-not-release>
                {c.doNotRelease.map((d, i) => (
                  <li key={i} className="rounded-xl bg-status-actionBg px-3 py-2 text-sm text-charcoal">
                    <p className="font-semibold">
                      {d.name} — {RESTRICTION_KIND_LABEL[d.kind as RestrictionKind] ?? "Restricted"}
                    </p>
                    <p>{d.instructions}</p>
                    {d.conflict && <p className="mt-0.5 text-xs font-semibold">Also marked “authorised to collect” in contacts — NOT cleared. Tell the office.</p>}
                  </li>
                ))}
              </ul>
            )}
            {c.noInformation.length > 0 && (
              <ul className="mt-2 flex flex-col gap-1.5" aria-label="No information or photos" data-no-information>
                {c.noInformation.map((d, i) => (
                  <li key={i} className="rounded-xl bg-status-attentionBg px-3 py-2 text-sm text-charcoal">
                    <p className="font-semibold">{d.name} — no information or photos</p>
                    <p>{d.instructions}</p>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-2 text-xs font-medium uppercase tracking-wide text-charcoal/60">Cleared to collect</p>
            {c.cleared.length === 0 ? (
              <p className="text-sm font-medium text-status-action">Nobody recorded — check with the office.</p>
            ) : (
              <ul className="text-sm text-charcoal" data-cleared>
                {c.cleared.map((p, i) => (
                  <li key={i}>
                    <span className="font-medium">{p.name}</span>
                    {p.relationship && <span className="text-charcoal/70"> · {p.relationship}</span>}
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
      {list.length === 0 && <p className="text-sm text-charcoal/70">No children match.</p>}
    </div>
  );
}
