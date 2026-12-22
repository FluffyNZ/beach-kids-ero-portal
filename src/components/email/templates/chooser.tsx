"use client";

import { useMemo, useState } from "react";
import Link from "next/link";

export type ChooserRow = { id: string; title: string; detail: string; href: string; badge?: string | null };

const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** A short searchable list for "Choose a …" from Email → Templates. Opening
 * a row goes to that email's own preparation step; nothing is sent or made. */
export function Chooser({ rows, label, empty, extra }: { rows: ChooserRow[]; label: string; empty: string; extra?: React.ReactNode }) {
  const [q, setQ] = useState("");
  const shown = useMemo(() => (q.trim() ? rows.filter((r) => fold(`${r.title} ${r.detail}`).includes(fold(q.trim()))) : rows), [rows, q]);
  return (
    <div className="flex flex-col gap-3" data-template-chooser>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="w-full sm:max-w-sm">
          <label htmlFor="chooser-search" className="sr-only">
            {label}
          </label>
          <input id="chooser-search" type="search" className="input min-h-[44px] md:min-h-0" placeholder={label} value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" data-chooser-search />
        </div>
        {extra}
      </div>
      {shown.length === 0 ? (
        <p className="rounded-2xl border border-charcoal/10 bg-white p-6 text-sm text-charcoal/70" data-chooser-empty>
          {rows.length === 0 ? empty : "Nothing matches that search."}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {shown.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-3 rounded-2xl border border-charcoal/10 bg-white px-4 py-3 sm:flex-nowrap" data-chooser-row={r.id}>
              <span className="min-w-0 flex-1">
                <span className="block font-medium text-charcoal">{r.title}</span>
                <span className="block text-sm text-charcoal/70">{r.detail}</span>
              </span>
              {r.badge && <span className="rounded-full bg-charcoal/[0.06] px-2.5 py-1 text-xs font-medium text-charcoal/80">{r.badge}</span>}
              <Link href={r.href} className="inline-flex min-h-[44px] items-center rounded-lg px-2 text-sm font-medium text-lilac-700 hover:underline" data-chooser-go={r.id}>
                Prepare <span aria-hidden="true">&nbsp;→</span>
                <span className="sr-only">: {r.title}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
