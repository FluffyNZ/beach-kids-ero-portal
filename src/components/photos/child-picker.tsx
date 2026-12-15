"use client";

// Photos: choose children by name, with their profile photo and current room.
import { useMemo, useState } from "react";
import { StaffAvatar } from "@/components/staff/staff-avatar";
import { CloseIcon } from "@/components/icons";
import type { PhotoChild, PhotoRoom } from "@/lib/data/photos";

export function ChildPicker({
  children,
  rooms,
  value,
  onChange,
  label = "Children pictured",
  id = "child-picker",
  includeLeft = false,
}: {
  children: PhotoChild[];
  rooms: PhotoRoom[];
  value: string[];
  onChange: (ids: string[]) => void;
  label?: string;
  id?: string;
  /** Also offer children who have left (to fix old photos). */
  includeLeft?: boolean;
}) {
  const [q, setQ] = useState("");
  const roomName = useMemo(() => new Map(rooms.map((r) => [r.id, r.name])), [rooms]);
  const byId = useMemo(() => new Map(children.map((c) => [c.id, c])), [children]);
  const term = q.trim().toLowerCase();
  const options = children
    .filter((c) => !value.includes(c.id) && (includeLeft || c.status === "active"))
    .filter((c) => !term || c.name.toLowerCase().includes(term))
    .slice(0, term ? 12 : 8);
  const add = (cid: string) => {
    onChange([...value, cid]);
    setQ("");
  };
  return (
    <div className="flex flex-col gap-2" data-child-picker={id}>
      <label className="label" htmlFor={id}>
        {label}
      </label>
      {value.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="Chosen children">
          {value.map((cid) => {
            const c = byId.get(cid);
            return (
              <li key={cid} className="flex max-w-full items-center gap-1.5 rounded-full bg-lilac-100 py-0.5 pl-0.5 pr-1 text-sm text-charcoal" data-chosen-child={c?.name ?? cid}>
                <StaffAvatar fullName={c?.name ?? "?"} photoUrl={c?.photoUrl ?? null} size="sm" decorative />
                <span className="min-w-0 max-w-[12rem] truncate">{c?.name ?? "A child"}</span>
                <button type="button" onClick={() => onChange(value.filter((x) => x !== cid))} className="rounded-full p-1 text-charcoal/60 hover:bg-white hover:text-charcoal" aria-label={`Remove ${c?.name ?? "child"}`}>
                  <CloseIcon className="h-3 w-3" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <input
        id={id}
        type="search"
        className="input"
        placeholder="Search by name"
        value={q}
        autoComplete="off"
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && options[0]) {
            e.preventDefault();
            add(options[0].id);
          }
        }}
      />
      {term && options.length > 0 && (
        <ul className="max-h-60 overflow-y-auto rounded-xl border border-charcoal/10 bg-white" role="listbox" aria-label="Children">
          {options.map((c) => (
            <li key={c.id}>
              <button type="button" role="option" aria-selected={false} onClick={() => add(c.id)} className="flex w-full items-center gap-2.5 px-3 py-2 text-left hover:bg-lilac-50" data-child-option={c.name}>
                <StaffAvatar fullName={c.name} photoUrl={c.photoUrl} size="row" decorative />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-charcoal">{c.name}</span>
                  <span className="block text-xs text-charcoal/60">{c.roomId ? roomName.get(c.roomId) ?? "No room" : "No room"}{c.status !== "active" ? " · left" : ""}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {term && options.length === 0 && <p className="text-xs text-charcoal/60">No child called that.</p>}
    </div>
  );
}
