"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDownIcon, CloseIcon, SlidersIcon } from "@/components/icons";
import { STAFF_CONTRACT_TYPES, STAFF_CONTRACT_TYPE_LABEL } from "@/lib/constants";
import { cn } from "@/lib/utils";
import type { DirectoryRoom, SortKey } from "./types";

type Value = { room: string; contractType: string; group: boolean; sort: SortKey; desc: boolean };
const ORDERS: { key: string; label: string; sort: SortKey; desc: boolean }[] = [
  { key: "name", label: "Name A–Z", sort: "name", desc: false },
  { key: "name-desc", label: "Name Z–A", sort: "name", desc: true },
  { key: "room", label: "Room", sort: "room", desc: false },
  { key: "type", label: "Employment", sort: "type", desc: false },
  { key: "qual", label: "Qualification", sort: "qual", desc: false },
];

/** Phones: one Filters button beside search, opening a bottom sheet with room, employment, order and grouping.
 * Nothing changes until Apply filters. Escape or a tap outside closes it. */
export function FiltersSheet({
  open,
  onOpen,
  onClose,
  count,
  rooms,
  noRoom,
  value,
  onApply,
}: {
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  count: number;
  rooms: DirectoryRoom[];
  noRoom: string;
  value: Value;
  onApply: (v: Value) => void;
}) {
  const [draft, setDraft] = useState(value);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const wasOpen = useRef(false);

  useEffect(() => {
    if (open) {
      setDraft(value);
      wasOpen.current = true;
      document.body.style.overflow = "hidden";
      sheetRef.current?.querySelector<HTMLElement>("h2")?.focus();
      const onKey = (e: KeyboardEvent) => {
        if (e.key === "Escape") {
          e.preventDefault();
          onClose();
        }
        if (e.key === "Tab") {
          const f = Array.from(sheetRef.current?.querySelectorAll<HTMLElement>("button, select, input") ?? []);
          if (!f.length) return;
          const first = f[0], last = f[f.length - 1];
          if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last.focus();
          } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
          }
        }
      };
      document.addEventListener("keydown", onKey);
      return () => {
        document.removeEventListener("keydown", onKey);
        document.body.style.overflow = "";
      };
    }
    if (wasOpen.current) {
      wasOpen.current = false;
      buttonRef.current?.focus({ preventScroll: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const orderKey = ORDERS.find((o) => o.sort === draft.sort && o.desc === draft.desc)?.key ?? "name";
  const select = "h-11 w-full appearance-none rounded-[10px] border border-[#DDDBE2] bg-white pl-3 pr-9 text-base text-charcoal outline-none focus-visible:ring-2 focus-visible:ring-lilac-700";

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={onOpen}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={count ? `Filters, ${count} on` : "Filters"}
        className={cn(
          "inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-[11px] border px-2.5 text-[14px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-700 lg:hidden min-[360px]:px-3",
          count ? "border-[#C5B9E6] bg-[#F4F1FC] text-lilac-700" : "border-[#DDDBE2] bg-white text-charcoal"
        )}
        data-filters-button
      >
        <SlidersIcon className="h-[18px] w-[18px]" />
        <span className="max-[359px]:sr-only">Filters</span>
        {count > 0 && <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-lg bg-[#E9E4F8] px-[5px] text-[12px]">{count}</span>}
      </button>

      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-[#26233650]" onClick={onClose} aria-hidden="true" />
          <div
            ref={sheetRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="staff-filters-title"
            className="absolute inset-x-0 bottom-0 max-h-[91dvh] overflow-y-auto rounded-t-[20px] bg-white pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_40px_rgba(31,27,53,0.16)]"
            data-filters-sheet
          >
            <div className="flex items-center justify-between border-b border-[#E6E4E9] px-[18px] py-3.5">
              <h2 id="staff-filters-title" tabIndex={-1} className="text-[20px] font-bold tracking-[-0.02em] text-charcoal outline-none">
                Filter staff
              </h2>
              <button type="button" onClick={onClose} aria-label="Close" className="grid h-11 w-11 place-items-center rounded-[9px] text-charcoal/60 hover:bg-lilac-100 hover:text-lilac-700">
                <CloseIcon className="h-5 w-5" />
              </button>
            </div>
            <div className="flex flex-col gap-3.5 p-[18px]">
              <Field label="Room">
                <select className={select} value={draft.room} onChange={(e) => setDraft({ ...draft, room: e.target.value })} data-sheet-room>
                  <option value="">All rooms</option>
                  {rooms.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                  <option value={noRoom}>No room</option>
                </select>
              </Field>
              <Field label="Employment type">
                <select className={select} value={draft.contractType} onChange={(e) => setDraft({ ...draft, contractType: e.target.value })} data-sheet-type>
                  <option value="">All types</option>
                  {STAFF_CONTRACT_TYPES.map((c) => (
                    <option key={c} value={c}>
                      {STAFF_CONTRACT_TYPE_LABEL[c]}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Sort order">
                <select
                  className={select}
                  value={orderKey}
                  onChange={(e) => {
                    const o = ORDERS.find((x) => x.key === e.target.value) ?? ORDERS[0];
                    setDraft({ ...draft, sort: o.sort, desc: o.desc });
                  }}
                  data-sheet-order
                >
                  {ORDERS.map((o) => (
                    <option key={o.key} value={o.key}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </Field>
              <label className="flex min-h-[44px] items-center gap-3 text-[15px] font-semibold text-charcoal">
                <input type="checkbox" className="h-5 w-5 rounded border-charcoal/30 text-lilac-700 focus:ring-lilac-700" checked={draft.group} onChange={(e) => setDraft({ ...draft, group: e.target.checked })} data-sheet-group />
                Group by room
              </label>
            </div>
            <div className="flex items-center justify-between gap-3 border-t border-[#E6E4E9] px-[18px] py-3.5">
              <button
                type="button"
                className="min-h-[44px] rounded px-1 text-[14px] font-semibold text-lilac-700 hover:underline"
                onClick={() => setDraft({ room: "", contractType: "", group: false, sort: "name", desc: false })}
                data-sheet-reset
              >
                Reset
              </button>
              <button type="button" className="btn-primary min-h-[44px] rounded-xl px-5" onClick={() => onApply(draft)} data-sheet-apply>
                Apply filters
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-[7px] text-[14px] font-semibold text-charcoal">
      {label}
      <span className="relative font-normal">
        {children}
        <ChevronDownIcon className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-charcoal/60" />
      </span>
    </label>
  );
}
