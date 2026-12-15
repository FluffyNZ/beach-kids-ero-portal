"use client";

// Photos → By child: every child, searchable, with how many photos they're in.
import { useState } from "react";
import Link from "next/link";
import { StaffAvatar } from "@/components/staff/staff-avatar";

export function ChildDirectory({ rows }: { rows: Array<{ id: string; name: string; room: string | null; left: boolean; count: number; photoUrl: string | null; latestUrl: string | null }> }) {
  const [q, setQ] = useState("");
  const [showLeft, setShowLeft] = useState(false);
  const term = q.trim().toLowerCase();
  const list = rows.filter((r) => (showLeft || !r.left || r.count > 0) && (!term || r.name.toLowerCase().includes(term)));
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <label className="sr-only" htmlFor="child-search">
          Search children
        </label>
        <input id="child-search" type="search" className="input max-w-sm" placeholder="Search by child's name" value={q} onChange={(e) => setQ(e.target.value)} data-child-search />
        <label className="flex items-center gap-2 text-sm text-charcoal/70">
          <input type="checkbox" className="h-4 w-4 accent-charcoal" checked={showLeft} onChange={(e) => setShowLeft(e.target.checked)} />
          Include children who have left
        </label>
      </div>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
        {list.map((r) => (
          <li key={r.id}>
            <Link href={`/photos?child=${r.id}`} className="group flex flex-col overflow-hidden rounded-2xl border border-charcoal/10 bg-white hover:shadow-cardHover" data-child-tile={r.name}>
              <div className="aspect-[4/3] bg-sand-100">
                {r.latestUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={r.latestUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full items-center justify-center text-xs text-charcoal/40">No photos yet</div>
                )}
              </div>
              <div className="flex items-center gap-2 p-2.5">
                <StaffAvatar fullName={r.name} photoUrl={r.photoUrl} size="row" decorative />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium text-charcoal">{r.name}</span>
                  <span className="block text-xs text-charcoal/60">
                    {r.count} photo{r.count === 1 ? "" : "s"}
                    {r.room ? ` · ${r.room}` : ""}
                    {r.left ? " · left" : ""}
                  </span>
                </span>
              </div>
            </Link>
          </li>
        ))}
      </ul>
      {list.length === 0 && <p className="text-sm text-charcoal/60">No child matches that name.</p>}
    </div>
  );
}
