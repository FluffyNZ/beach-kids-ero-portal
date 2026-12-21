"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AwardIcon, ChevronDownIcon, CloseIcon, FinancesIcon, GroupIcon, SearchIcon, ShieldCheckIcon, SortDownIcon, SortUpIcon, UploadIcon } from "@/components/icons";
import { STAFF_CONTRACT_TYPES, STAFF_CONTRACT_TYPE_LABEL } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { LinkMenu } from "./directory/menu";
import { RoomLabel, ROW_GRID, StaffRowView } from "./directory/row";
import { FiltersSheet } from "./directory/filters-sheet";
import { normalise } from "./directory/format";
import { hasReason, needsAttention, type DirectoryRoom, type DirectoryStaff, type Reason, type SortKey, type StaffTool, type View } from "./directory/types";

export type { DirectoryStaff } from "./directory/types";

const NO_ROOM = "none";
const VIEW_LABEL: Record<View, string> = { active: "Active", needs: "Needs attention", former: "Former" };
const REASON_LABEL: Record<Exclude<Reason, "">, string> = { missing: "Missing documents", documents: "Renewals", reviews: "Qualification reviews" };
const TOOL_ICON: Record<StaffTool["key"], ReactNode> = {
  safety: <ShieldCheckIcon className="h-[18px] w-[18px]" />,
  registrations: <AwardIcon className="h-[18px] w-[18px]" />,
  "pay-parity": <FinancesIcon className="h-[18px] w-[18px]" />,
  import: <UploadIcon className="h-[18px] w-[18px]" />,
};
const PLACE_KEY = "earlydesk:staff-directory:place";

type Initial = { q: string; room: string; contractType: string; view: View; reason: Reason; group: boolean; sort: SortKey; desc: boolean };

/** Staff: the team directory. Everyone (active and former) is loaded once and
 * filtered in the browser, so every count agrees with the list; the view and
 * filters are kept in the address so it can be bookmarked and returned to. */
export function StaffDirectory({
  staffList,
  rooms,
  tools,
  addButton,
  initial,
}: {
  staffList: DirectoryStaff[];
  rooms: DirectoryRoom[];
  tools: StaffTool[];
  addButton: ReactNode;
  initial: Initial;
}) {
  const [query, setQuery] = useState(initial.q);
  const [room, setRoom] = useState(initial.room);
  const [contractType, setContractType] = useState(initial.contractType);
  const [view, setView] = useState<View>(initial.view);
  const [reason, setReason] = useState<Reason>(initial.reason);
  const [group, setGroup] = useState(initial.group);
  const [sort, setSort] = useState<SortKey>(initial.sort);
  const [desc, setDesc] = useState(initial.desc);
  const [expanded, setExpanded] = useState<Set<string>>(() =>
    initial.reason === "missing" ? new Set(staffList.filter((s) => needsAttention(s) && s.missingRequired.length > 0).map((s) => s.id)) : new Set()
  );
  const [sheetOpen, setSheetOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  // Keep the address in step (bookmarks, and coming back from a profile).
  useEffect(() => {
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());
    if (room) params.set("room", room);
    if (contractType) params.set("contractType", contractType);
    if (view === "former") params.set("status", "former");
    if (view === "needs") params.set("show", reason || "attention");
    if (group) params.set("group", "rooms");
    if (sort !== "name") params.set("sort", sort);
    if (desc) params.set("dir", "desc");
    const qs = params.toString();
    window.history.replaceState(window.history.state, "", qs ? `?${qs}` : window.location.pathname);
  }, [query, room, contractType, view, reason, group, sort, desc]);

  // Coming back from a profile: the same rows open and the same scroll position.
  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(PLACE_KEY) ?? "null") as { search: string; y: number; open: string[]; at: number } | null;
      sessionStorage.removeItem(PLACE_KEY);
      if (saved && saved.search === window.location.search && Date.now() - saved.at < 30 * 60 * 1000) {
        if (saved.open.length) setExpanded(new Set(saved.open));
        requestAnimationFrame(() => window.scrollTo(0, saved.y));
      }
    } catch {
      /* private browsing: start at the top */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const expandedRef = useRef(expanded);
  expandedRef.current = expanded;
  const savePlace = () => {
    try {
      sessionStorage.setItem(PLACE_KEY, JSON.stringify({ search: window.location.search, y: window.scrollY, open: Array.from(expandedRef.current), at: Date.now() }));
    } catch {
      /* ignore */
    }
  };

  // "/" jumps to search unless you're already typing somewhere.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName))) return;
      if (document.querySelector("dialog[open], [role='dialog'], [role='menu']")) return;
      e.preventDefault();
      searchRef.current?.focus();
      searchRef.current?.select();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const roomOrder = useMemo(() => new Map(rooms.map((r, i) => [r.id, i])), [rooms]);
  const sets = useMemo(
    () => ({
      active: staffList.filter((s) => s.status === "active"),
      needs: staffList.filter(needsAttention),
      former: staffList.filter((s) => s.status === "former"),
    }),
    [staffList]
  );

  const q = normalise(query);
  const matches = (s: DirectoryStaff) =>
    (!q || normalise(`${s.fullName} ${s.role ?? ""}`).includes(q)) &&
    (!room || (room === NO_ROOM ? !s.roomId : s.roomId === room)) &&
    (!contractType || s.contractType === contractType);

  const compare = (a: DirectoryStaff, b: DirectoryStaff) => {
    const byName = a.fullName.localeCompare(b.fullName, "en-NZ");
    let d = 0;
    if (sort === "room") d = (a.roomId ? roomOrder.get(a.roomId) ?? 998 : 999) - (b.roomId ? roomOrder.get(b.roomId) ?? 998 : 999);
    if (sort === "type") d = (a.contractLabel ?? "~").localeCompare(b.contractLabel ?? "~", "en-NZ");
    if (sort === "qual") d = (a.qualification?.label ?? "~").localeCompare(b.qualification?.label ?? "~", "en-NZ");
    // Renewals: overdue and soonest first.
    if (view === "needs" && reason === "documents" && sort === "name") d = (a.renewals[0]?.days ?? 0) - (b.renewals[0]?.days ?? 0);
    if (view === "needs" && reason === "reviews" && sort === "name") d = (a.review?.days ?? 0) - (b.review?.days ?? 0);
    return (desc ? -1 : 1) * (d || byName);
  };
  const inView = sets[view];
  const shown = inView.filter((s) => matches(s) && (view !== "needs" || hasReason(s, reason))).sort(compare);

  const filtersOn = Boolean(q || room || contractType);
  function clearFilters() {
    setQuery("");
    setRoom("");
    setContractType("");
    searchRef.current?.focus();
  }
  function chooseView(v: View) {
    setView(v);
    setReason("");
    setExpanded(new Set());
  }
  function chooseReason(r: Reason) {
    const next = reason === r ? "" : r;
    setReason(next);
    // Missing documents: show everyone's list straight away.
    setExpanded(next === "missing" ? new Set(sets.needs.filter((s) => s.missingRequired.length > 0).map((s) => s.id)) : new Set());
  }
  function toggleRow(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  function sortBy(key: SortKey) {
    if (sort === key) setDesc((d) => !d);
    else {
      setSort(key);
      setDesc(false);
    }
  }

  const roomName = room === NO_ROOM ? "No room" : rooms.find((r) => r.id === room)?.name;
  const typeName = contractType ? STAFF_CONTRACT_TYPE_LABEL[contractType as keyof typeof STAFF_CONTRACT_TYPE_LABEL] : null;
  const phoneFilterCount = (room ? 1 : 0) + (contractType ? 1 : 0) + (group ? 1 : 0);
  const selectBase =
    "h-[42px] w-full min-w-[123px] appearance-none rounded-[11px] border bg-white pl-3.5 pr-9 text-[14px] text-charcoal outline-none transition-colors hover:border-[#CBC6DC] hover:bg-lilac-50 focus-visible:ring-2 focus-visible:ring-lilac-700";

  // The line above the list: what the numbers mean.
  let summary: ReactNode = null;
  if (view === "needs") {
    summary = reason ? (
      <>
        <b className="text-charcoal">{shown.length} staff</b>{" "}
        {reason === "missing" ? "missing required documents" : reason === "reviews" ? "with qualification reviews overdue or due within 90 days" : "with documents expired or due within 90 days"}
      </>
    ) : (
      <>
        <b className="text-charcoal">{shown.length} staff</b> · Each person is counted once. Renewals and reviews include overdue items and the next 90 days.
      </>
    );
  } else if (filtersOn) {
    summary = (
      <>
        <b className="text-charcoal">{shown.length}</b> of {inView.length} {view} staff
      </>
    );
  }

  const header = (
    <div role="row" className={cn("hidden min-h-[46px] items-center bg-[#FCFBFC] text-[13px] font-semibold text-charcoal/75 lg:grid", ROW_GRID)}>
      <SortHead label="Staff member" k="name" sort={sort} desc={desc} onSort={sortBy} />
      <SortHead label="Room" k="room" sort={sort} desc={desc} onSort={sortBy} />
      <div className="hidden xl:block" role="columnheader" aria-sort={sort === "type" ? (desc ? "descending" : "ascending") : "none"}>
        <SortHead label="Employment" k="type" sort={sort} desc={desc} onSort={sortBy} bare />
      </div>
      <SortHead label="Qualification" k="qual" sort={sort} desc={desc} onSort={sortBy} />
      <div role="columnheader">Documents</div>
      <div role="columnheader">
        <span className="sr-only">Actions</span>
      </div>
    </div>
  );
  const rowsFor = (list: DirectoryStaff[]) =>
    list.map((p) => <StaffRowView key={p.id} person={p} expanded={expanded.has(p.id)} onToggle={() => toggleRow(p.id)} onNavigate={savePlace} />);

  let body: ReactNode;
  if (group) {
    const order = [...rooms.map((r) => ({ id: r.id as string | null, name: r.name as string | null, color: r.color })), { id: null, name: null, color: null }];
    if (sort === "room" && desc) order.reverse();
    body = order.map((r) => {
      const list = shown.filter((p) => (r.id ? p.roomId === r.id : !p.roomId));
      if (!list.length) return null;
      return (
        <div key={r.id ?? "none"} role="rowgroup" data-room-group={r.name ?? "No room"}>
          <div role="row" className="flex items-center gap-2.5 border-t border-[#E6E4E9] bg-[#F8F7FB] px-4 py-3 text-[15px] font-semibold text-charcoal first:border-t-0 lg:px-[22px] lg:first:border-t">
            <span role="cell" className="flex items-center gap-2.5">
              <RoomLabel name={r.name} color={r.color} />
              <span className="inline-flex h-[22px] min-w-[23px] items-center justify-center rounded-lg border border-[#E6E4E9] bg-white px-[7px] text-[13px] font-semibold text-charcoal/75">
                {list.length}
              </span>
              <span className="sr-only">{list.length === 1 ? "person" : "people"}</span>
            </span>
          </div>
          {rowsFor(list)}
        </div>
      );
    });
  } else body = rowsFor(shown);

  const empty = filtersOn
    ? { title: "No matching staff", text: "Try another name, room or employment type." }
    : view === "needs" && reason === "reviews"
      ? { title: "No qualification reviews due", text: "No reviews are overdue or due within the next 90 days." }
      : view === "needs" && reason === "documents"
        ? { title: "No renewals due", text: "No documents are expired or due within the next 90 days." }
        : view === "needs" && reason === "missing"
          ? { title: "No missing documents", text: "Everyone has their required documents on file." }
          : view === "needs"
            ? { title: "Nothing needs attention", text: "No missing documents, renewals or reviews due in the next 90 days." }
            : view === "former"
              ? { title: "No former staff", text: "People marked as former staff appear here." }
              : { title: "No staff yet", text: "Add a staff member to start the directory." };

  return (
    <div className="flex flex-col" data-staff-directory>
      {/* Header */}
      <div className="flex items-center justify-between gap-2.5 sm:gap-4">
        <h1 className="text-[29px] font-bold leading-tight tracking-[-0.035em] text-charcoal sm:text-[34px]">Staff</h1>
        <div className="flex items-center gap-[7px] sm:gap-2.5">
          {tools.length > 0 && (
            <LinkMenu
              title="Staff tools"
              items={tools.map((t) => ({ key: t.key, label: t.label, href: t.href, icon: TOOL_ICON[t.key] }))}
              trigger={
                <>
                  <span className="sm:hidden">Tools</span>
                  <span className="hidden sm:inline">Staff tools</span>
                  <ChevronDownIcon className="h-[17px] w-[17px]" />
                </>
              }
              buttonClassName="inline-flex min-h-[44px] items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-[#DDDBE2] bg-white px-3 text-[14px] font-semibold text-charcoal transition-colors hover:border-[#CBC6DC] hover:bg-lilac-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-700 aria-expanded:bg-lilac-50 sm:px-[15px]"
              buttonLabel="Staff tools"
              dataAttr={{ "data-staff-tools": "" }}
              onNavigate={savePlace}
            />
          )}
          {addButton}
        </div>
      </div>

      {/* Active · Needs attention · Former */}
      <div role="group" aria-label="Staff view" className="mb-4 mt-[17px] flex items-end gap-[clamp(10px,4.4vw,26px)] overflow-x-auto shadow-[inset_0_-1px_0_#DDDBE2] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:mb-[22px] sm:mt-[22px] sm:gap-[30px]" data-staff-views>
        {(["active", "needs", "former"] as const).map((v) => {
          const n = sets[v].length;
          const on = view === v;
          return (
            <button
              key={v}
              type="button"
              aria-pressed={on}
              onClick={() => chooseView(v)}
              className={cn(
                "relative inline-flex min-h-[46px] shrink-0 items-center gap-[5px] whitespace-nowrap border-b-2 px-0.5 pb-3 pt-1.5 text-[14px] max-[359px]:gap-1 max-[359px]:text-[13px] tracking-[-0.01em] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-lilac-700 sm:gap-2 sm:text-[15px]",
                on ? "border-lilac-700 font-semibold text-lilac-700" : "border-transparent text-charcoal/65 hover:text-charcoal"
              )}
              data-view={v}
            >
              {VIEW_LABEL[v]}
              <span
                className={cn(
                  "inline-flex h-5 min-w-[20px] items-center justify-center rounded-lg px-[5px] text-[12px] max-[359px]:min-w-[18px] max-[359px]:px-1 max-[359px]:text-[11px] font-semibold leading-none sm:h-[22px] sm:min-w-[23px] sm:px-[7px] sm:text-[13px]",
                  v === "needs" && n > 0 ? "bg-[#FCEBD1] text-[#88520A]" : on ? "bg-[#E9E4F8] text-lilac-700" : "bg-[#ECEAEC] text-charcoal/75"
                )}
                data-view-count
              >
                {n}
              </span>
            </button>
          );
        })}
      </div>

      {/* Search and filters */}
      <div className="mb-3 flex items-center justify-between gap-2 sm:mb-4 sm:gap-4">
        <label className="flex h-11 min-w-0 flex-1 items-center gap-[9px] rounded-[11px] border border-[#DDDBE2] bg-white pl-[13px] pr-[9px] text-charcoal/60 transition-shadow focus-within:border-[#8470B9] focus-within:shadow-[0_0_0_2px_#EFEDF9] lg:h-[42px] lg:max-w-[460px]">
          <SearchIcon className="h-[18px] w-[18px] shrink-0" />
          <span className="sr-only">Search by name or role</span>
          <input
            ref={searchRef}
            type="search"
            autoComplete="off"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && query) {
                e.preventDefault();
                setQuery("");
              }
            }}
            placeholder="Search by name or role"
            className="peer h-10 w-full min-w-0 border-0 bg-transparent p-0 text-base text-charcoal outline-none placeholder:text-[14px] placeholder:text-charcoal/55 focus:ring-0 lg:text-[15px] lg:placeholder:text-[15px] [&::-webkit-search-cancel-button]:hidden"
            data-staff-search
          />
          {query ? (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                searchRef.current?.focus();
              }}
              className="-mr-1 grid h-9 w-9 shrink-0 place-items-center rounded-lg text-charcoal/55 hover:bg-lilac-50 hover:text-lilac-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-700"
              aria-label="Clear search"
              data-clear-search
            >
              <CloseIcon className="h-4 w-4" />
            </button>
          ) : (
            <kbd className="hidden rounded-[5px] border border-[#E6E4E9] bg-[#FBFAFC] px-[7px] py-px font-sans text-[13px] text-charcoal/55 peer-focus:hidden xl:inline" aria-hidden="true">
              /
            </kbd>
          )}
        </label>

        <div className="hidden items-center gap-2.5 lg:flex">
          <span className="relative">
            <select aria-label="Room" value={room} onChange={(e) => setRoom(e.target.value)} className={cn(selectBase, room ? "border-[#C5B9E6] bg-[#F4F1FC] text-lilac-700" : "border-[#DDDBE2]")} data-filter-room>
              <option value="">All rooms</option>
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
              <option value={NO_ROOM}>No room</option>
            </select>
            <ChevronDownIcon className="pointer-events-none absolute right-3 top-1/2 h-[15px] w-[15px] -translate-y-1/2 text-charcoal/60" />
          </span>
          <span className="relative">
            <select aria-label="Employment type" value={contractType} onChange={(e) => setContractType(e.target.value)} className={cn(selectBase, contractType ? "border-[#C5B9E6] bg-[#F4F1FC] text-lilac-700" : "border-[#DDDBE2]")} data-filter-type>
              <option value="">All types</option>
              {STAFF_CONTRACT_TYPES.map((c) => (
                <option key={c} value={c}>
                  {STAFF_CONTRACT_TYPE_LABEL[c]}
                </option>
              ))}
            </select>
            <ChevronDownIcon className="pointer-events-none absolute right-3 top-1/2 h-[15px] w-[15px] -translate-y-1/2 text-charcoal/60" />
          </span>
          <button
            type="button"
            aria-pressed={group}
            onClick={() => setGroup((g) => !g)}
            title="Group by room"
            className={cn(
              "inline-flex h-[42px] items-center gap-[7px] whitespace-nowrap rounded-[11px] border px-3 text-[14px] transition-colors hover:border-[#CBC6DC] hover:bg-lilac-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-700 xl:px-[15px]",
              group ? "border-[#C5B9E6] bg-[#F4F1FC] text-lilac-700" : "border-[#DDDBE2] bg-white text-charcoal"
            )}
            data-group-rooms
          >
            <GroupIcon className="h-[17px] w-[17px]" />
            <span className="hidden xl:inline">Group by room</span>
            <span className="sr-only xl:hidden">Group by room</span>
          </button>
        </div>

        <FiltersSheet
          open={sheetOpen}
          onOpen={() => setSheetOpen(true)}
          onClose={() => setSheetOpen(false)}
          count={phoneFilterCount}
          rooms={rooms}
          noRoom={NO_ROOM}
          value={{ room, contractType, group, sort, desc }}
          onApply={(v) => {
            setRoom(v.room);
            setContractType(v.contractType);
            setGroup(v.group);
            setSort(v.sort);
            setDesc(v.desc);
            setSheetOpen(false);
          }}
        />
      </div>

      {/* What the numbers mean, Clear filters and the attention categories */}
      {(summary || filtersOn) && (
        <div className="mb-2 flex min-h-[32px] flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] leading-[1.4] text-charcoal/65 sm:text-[14px]" data-staff-summary aria-live="polite">
          <span>
            {summary}
            {(roomName || typeName) && <span className="lg:hidden"> · {[roomName, typeName].filter(Boolean).join(" · ")}</span>}
          </span>
          {filtersOn && (
            <button
              type="button"
              onClick={clearFilters}
              className="ml-auto inline-flex min-h-[36px] items-center gap-1.5 rounded text-[14px] font-semibold text-lilac-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-700 max-lg:min-h-[44px]"
              data-clear-filters
            >
              <CloseIcon className="h-4 w-4" />
              Clear filters
            </button>
          )}
        </div>
      )}
      {view === "needs" && (
        <div className="mb-3.5 flex flex-wrap gap-[7px]" role="group" aria-label="What needs attention" data-reasons>
          {([["", "All"], ...Object.entries(REASON_LABEL)] as [Reason, string][]).map(([key, label]) => {
            const n = sets.needs.filter((s) => matches(s) && hasReason(s, key)).length;
            const on = reason === key;
            return (
              <button
                key={key || "all"}
                type="button"
                aria-pressed={on}
                onClick={() => chooseReason(key)}
                className={cn(
                  "inline-flex min-h-[44px] items-center gap-[5px] whitespace-nowrap rounded-[10px] border px-2.5 text-[13px] transition-colors hover:border-[#CBC6DC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-700 lg:min-h-[36px] lg:gap-[7px] lg:px-3 lg:text-[14px]",
                  on ? "border-[#C5B9E6] bg-[#F4F1FC] text-lilac-700" : "border-[#DDDBE2] bg-white text-charcoal"
                )}
                data-reason={key || "all"}
              >
                {label} <b className="text-[13px] font-semibold">{n}</b>
                <span className="sr-only">{n === 1 ? "person" : "people"}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* The list */}
      {shown.length === 0 ? (
        <section className="rounded-2xl border border-[#E6E4E9] bg-white px-6 py-12 text-center" data-staff-empty>
          <h2 className="text-base font-semibold tracking-[-0.01em] text-charcoal">{empty.title}</h2>
          <p className="mx-auto mt-1.5 max-w-sm text-[14px] text-charcoal/65">{empty.text}</p>
          {filtersOn && (
            <button type="button" className="btn-secondary mx-auto mt-4 min-h-[44px] rounded-xl" onClick={clearFilters}>
              Clear filters
            </button>
          )}
        </section>
      ) : (
        <section role="table" aria-label="Staff directory" aria-rowcount={shown.length + 1} className="overflow-clip rounded-2xl border border-[#E6E4E9] bg-white" data-staff-list>
          {header}
          <div className="[&>[role=rowgroup]:first-child>[role=row]]:max-lg:border-t-0">{body}</div>
        </section>
      )}
      <p className="flex justify-between px-[3px] py-[15px] text-[13px] text-charcoal/60" data-staff-count>
        <span>
          {shown.length} {shown.length === 1 ? "person" : "people"}
        </span>
      </p>
    </div>
  );
}

function SortHead({ label, k, sort, desc, onSort, bare }: { label: string; k: SortKey; sort: SortKey; desc: boolean; onSort: (k: SortKey) => void; bare?: boolean }) {
  const on = sort === k;
  const button = (
    <button
      type="button"
      onClick={() => onSort(k)}
      className="inline-flex min-h-[40px] items-center gap-1.5 rounded hover:text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-700"
      title={`Sort by ${label.toLowerCase()}`}
      data-sort={k}
    >
      {label}
      {on && (desc ? <SortDownIcon className="h-[15px] w-[15px]" /> : <SortUpIcon className="h-[15px] w-[15px]" />)}
    </button>
  );
  if (bare) return button;
  return (
    <div role="columnheader" aria-sort={on ? (desc ? "descending" : "ascending") : "none"}>
      {button}
    </div>
  );
}
