"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveParentGuardians } from "@/lib/actions/parent-guardians";
import { guardianCounts, mumAndDadToTick, realChanges, withChanges, type GuardianChild } from "@/lib/children/parent-guardian";
import { cn } from "@/lib/utils";

/** Every current child's contacts with one tick each: parent or guardian. Nothing is saved until Save changes. */
export function ParentGuardianList({ list }: { list: GuardianChild[] }) {
  const children = list;
  const router = useRouter();
  const [changes, setChanges] = useState<Record<string, boolean>>({});
  const [onlyNone, setOnlyNone] = useState(false);
  const [query, setQuery] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const shown = useMemo(() => withChanges(children, changes), [children, changes]);
  const counts = guardianCounts(shown);
  const pendingChanges = realChanges(children, changes);
  const helper = mumAndDadToTick(shown);
  const q = query.trim().toLowerCase();
  // "Nobody marked" goes by what's saved, so a child doesn't vanish the moment you tick someone.
  const savedNone = new Set(children.filter((c) => !c.contacts.some((k) => k.guardian)).map((c) => c.id));
  const visible = shown.filter((c) => (!onlyNone || savedNone.has(c.id)) && (!q || c.name.toLowerCase().includes(q) || c.contacts.some((k) => k.name.toLowerCase().includes(q))));

  const save = () =>
    start(async () => {
      setError(null);
      setMessage(null);
      const res = await saveParentGuardians(pendingChanges);
      if (!res.ok) { setError(res.error); return; }
      setChanges({});
      setMessage(`Saved ${res.changed} ${res.changed === 1 ? "change" : "changes"}.`);
      router.refresh();
    });

  return (
    <div className="flex flex-col gap-4" data-guardians>
      <p className="text-sm text-charcoal" data-guardians-summary>
        <strong>{counts.ticked}</strong> of {counts.contacts} contacts are marked as a parent or guardian. {counts.childrenNone === 0 ? "Every child has at least one." : <><strong>{counts.childrenNone}</strong> {counts.childrenNone === 1 ? "child has" : "children have"} nobody marked.</>}
      </p>
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-charcoal/10 bg-white px-4 py-3">
        <input className="min-w-[12rem] flex-1 rounded-xl border border-charcoal/15 px-3 py-2 text-sm" placeholder="Find a child or contact" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Find a child or contact" data-guardians-search />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="h-4 w-4 accent-lilac-600" checked={onlyNone} onChange={(e) => setOnlyNone(e.target.checked)} data-guardians-only-none />
          Only children with nobody marked
        </label>
        <button type="button" className="btn-secondary min-h-[40px]" disabled={helper.length === 0} onClick={() => setChanges({ ...changes, ...Object.fromEntries(helper.map((id) => [id, true])) })} data-guardians-mum-dad>
          Tick everyone listed as Mum or Dad ({helper.length})
        </button>
      </div>
      <p className="text-xs text-charcoal/70">The button only ticks the boxes for you to look over: nothing is saved until you press Save changes. It skips anyone marked no access. Ticking someone here doesn&apos;t change who can collect a child or give anyone a login.</p>

      {visible.length === 0 && <p className="text-sm text-charcoal/70" data-guardians-empty>No children match.</p>}
      <ul className="flex flex-col gap-3">
        {visible.map((c) => (
          <li key={c.id} className="rounded-2xl border border-charcoal/10 bg-white px-4 py-3" data-guardians-child={c.id}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-sm font-semibold text-charcoal">{c.name}{c.room ? <span className="font-normal text-charcoal/70"> · {c.room}</span> : null}</p>
              <Link href={`/children/${c.id}`} className="text-xs text-lilac-700 hover:underline">Open profile</Link>
            </div>
            {c.contacts.length === 0 && <p className="mt-1 text-sm text-charcoal/70">No contacts on file.</p>}
            {c.contacts.length > 0 && !c.contacts.some((k) => k.guardian) && <p className="mt-1 text-xs font-medium text-charcoal" data-guardians-none>Nobody marked yet</p>}
            <ul className="mt-1 flex flex-col">
              {c.contacts.map((k) => {
                const changed = k.id in changes && pendingChanges.some((p) => p.contactId === k.id);
                return (
                  <li key={k.id}>
                    <label className={cn("flex min-h-[40px] items-center gap-3 rounded-lg px-1 text-sm", changed && "bg-lilac-50")}>
                      <input type="checkbox" className="h-5 w-5 accent-lilac-600" checked={k.guardian} onChange={(e) => setChanges({ ...changes, [k.id]: e.target.checked })} aria-label={`${k.name} is a parent or guardian of ${c.name}`} data-guardians-tick={k.id} />
                      <span className="flex-1">
                        <span className="font-medium text-charcoal">{k.name}</span>
                        <span className="text-charcoal/70"> · {k.relationship ?? "relationship not recorded"}</span>
                        <span className="block text-xs text-charcoal/60">{[k.email ?? "no email address", k.canPickUp ? "on the pick-up list" : null, k.noAccess ? "marked no access" : null, changed ? "not saved yet" : null].filter(Boolean).join(" · ")}</span>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </li>
        ))}
      </ul>

      <div className="sticky bottom-3 z-10 rounded-2xl border border-charcoal/15 bg-white px-4 py-3 shadow-lg" data-guardians-bar>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-charcoal" role="status" data-guardians-status>
            {error ? error : pendingChanges.length ? `${pendingChanges.length} ${pendingChanges.length === 1 ? "change" : "changes"} not saved yet.` : message ?? "Tick the parents and guardians, then save."}
          </p>
          <div className="flex gap-2">
            {pendingChanges.length > 0 && <button type="button" className="btn-ghost min-h-[44px]" onClick={() => setChanges({})} data-guardians-undo>Undo</button>}
            <button type="button" className="btn-primary min-h-[44px]" disabled={pending || pendingChanges.length === 0} onClick={save} data-guardians-save>{pending ? "Saving…" : "Save changes"}</button>
          </div>
        </div>
      </div>
    </div>
  );
}
