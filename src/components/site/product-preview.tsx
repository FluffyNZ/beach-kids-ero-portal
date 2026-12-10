"use client";

// The clickable product preview on the public homepage. Everything here
// runs in the visitor's browser against the fictional data in
// sample-centre.ts: no requests, no sign-in, nothing saved. Changes reset
// when the page is reloaded (or with "Reset sample").

import { useRef, useState } from "react";
import { cn } from "@/lib/utils";
import {
  FRIDAY_COVER_OPTIONS,
  FRIDAY_GAP,
  NEXT_ORDER_DAY,
  ORDER_ITEMS,
  QUICK_ADD,
  ROOM_CHECKS,
  SAMPLE_CENTRE_NAME,
  SAMPLE_DATE_LABEL,
  SAMPLE_ROOMS,
  TODAY_AWAY,
  TODAY_SHIFTS,
  WEEK_DAYS,
  WEEK_ROSTER,
  roomName,
  type OrderItem,
  type SampleRoomCheck,
  type WeekDay,
} from "./sample-centre";

type TabId = "today" | "roster" | "checks" | "orders";

const TABS: { id: TabId; label: string; hint: string }[] = [
  { id: "today", label: "Today", hint: "Tap a room to see who's on and who's covering." },
  { id: "roster", label: "Weekly roster", hint: "Kererū is short on Friday afternoon. Open Friday and arrange cover." },
  { id: "checks", label: "Room checks", hint: "Kererū's morning check isn't finished. Tick the last items and sign it off." },
  { id: "orders", label: "Order list", hint: "Add gloves to the next order and see which room asked for them." },
];

export function ProductPreview() {
  const [tab, setTab] = useState<TabId>("today");
  const [resetKey, setResetKey] = useState(0);
  const tabRefs = useRef<Record<TabId, HTMLButtonElement | null>>({ today: null, roster: null, checks: null, orders: null });
  const active = TABS.find((t) => t.id === tab)!;

  const go = (id: TabId, focus = false) => {
    setTab(id);
    if (focus) tabRefs.current[id]?.focus();
  };

  const onKey = (e: React.KeyboardEvent) => {
    const i = TABS.findIndex((t) => t.id === tab);
    let next = -1;
    if (e.key === "ArrowRight") next = (i + 1) % TABS.length;
    if (e.key === "ArrowLeft") next = (i - 1 + TABS.length) % TABS.length;
    if (e.key === "Home") next = 0;
    if (e.key === "End") next = TABS.length - 1;
    if (next >= 0) {
      e.preventDefault();
      go(TABS[next].id, true);
    }
  };

  return (
    <div data-product-preview>
      <div
        role="tablist"
        aria-label="Sample centre views"
        onKeyDown={onKey}
        className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:justify-center"
      >
        {TABS.map((t) => (
          <button
            key={t.id}
            ref={(el) => {
              tabRefs.current[t.id] = el;
            }}
            type="button"
            role="tab"
            id={`preview-tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls="preview-panel"
            tabIndex={tab === t.id ? 0 : -1}
            onClick={() => go(t.id)}
            className={cn(
              "min-h-[44px] shrink-0 whitespace-nowrap rounded-full border px-4 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/40 focus-visible:ring-offset-2",
              tab === t.id ? "border-charcoal bg-charcoal text-white" : "border-charcoal/15 bg-white text-charcoal hover:bg-lilac-50"
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      <p className="mt-4 text-center text-sm text-charcoal/75" aria-live="polite" data-preview-hint>
        <span className="font-medium text-charcoal">Try it:</span> {active.hint}
      </p>

      <div className="mt-5 overflow-hidden rounded-2xl border border-charcoal/10 bg-white shadow-[0_1px_2px_rgba(41,39,53,0.04),0_12px_32px_rgba(41,39,53,0.08)]">
        <div className="flex items-center justify-between gap-3 border-b border-charcoal/10 bg-canvas px-4 py-2.5">
          <div className="flex min-w-0 items-center gap-2 text-xs text-charcoal/70">
            <span aria-hidden="true" className="flex gap-1">
              <span className="h-2.5 w-2.5 rounded-full bg-charcoal/15" />
              <span className="h-2.5 w-2.5 rounded-full bg-charcoal/15" />
              <span className="h-2.5 w-2.5 rounded-full bg-charcoal/15" />
            </span>
            <span className="ml-2 truncate">Sample centre · fictional people and numbers</span>
          </div>
          <button
            type="button"
            onClick={() => setResetKey((k) => k + 1)}
            className="shrink-0 rounded-md px-2 py-1 text-xs font-medium text-lilac-700 hover:bg-lilac-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-700"
          >
            Reset sample
          </button>
        </div>

        <div className="flex">
          <SampleSidebar tab={tab} />
          <div
            role="tabpanel"
            id="preview-panel"
            aria-labelledby={`preview-tab-${tab}`}
            className="min-h-[30rem] min-w-0 flex-1 bg-canvas/60 p-4 sm:p-6"
            key={`${tab}-${resetKey}`}
          >
            {tab === "today" && <TodayView onOpen={(id) => go(id)} />}
            {tab === "roster" && <RosterView />}
            {tab === "checks" && <ChecksView />}
            {tab === "orders" && <OrdersView />}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */

function SampleSidebar({ tab }: { tab: TabId }) {
  const items: { label: string; on: boolean }[] = [
    { label: "Home", on: tab === "today" },
    { label: "Roster", on: tab === "roster" },
    { label: "Room checks", on: tab === "checks" },
    { label: "Stock orders", on: tab === "orders" },
    { label: "Tasks", on: false },
  ];
  return (
    <div aria-hidden="true" className="hidden w-48 shrink-0 border-r border-charcoal/10 bg-white px-3 py-5 lg:block">
      <div className="flex items-center gap-2 px-2">
        <svg viewBox="0 0 360 360" className="h-6 w-6">
          <g fill="#A393CB" transform="translate(25 79)">
            <rect x="0" y="0" width="90" height="202" rx="40" />
            <rect x="110" y="9" width="200" height="79" rx="32" />
            <rect x="110" y="116" width="149" height="74" rx="31" />
          </g>
        </svg>
        <span className="text-sm font-semibold text-charcoal">{SAMPLE_CENTRE_NAME}</span>
      </div>
      <ul className="mt-6 space-y-1">
        {items.map((i) => (
          <li key={i.label} className={cn("rounded-lg px-3 py-2 text-sm", i.on ? "bg-lilac-100 font-medium text-charcoal" : "text-charcoal/70")}>
            {i.label}
          </li>
        ))}
      </ul>
    </div>
  );
}

function ViewHeader({ title, sub }: { title: string; sub?: React.ReactNode }) {
  return (
    <div className="mb-4">
      <h3 className="text-xl font-semibold tracking-tight text-charcoal">{title}</h3>
      <p className="mt-1 flex flex-wrap items-center gap-x-2 text-sm text-charcoal/70">
        <span>{SAMPLE_DATE_LABEL}</span>
        <span aria-hidden="true">·</span>
        <span className="inline-flex items-center gap-1.5 font-medium text-charcoal">
          <span aria-hidden="true" className="h-2 w-2 rounded-full bg-lilac-400" />
          {SAMPLE_CENTRE_NAME}
        </span>
        {sub}
      </p>
    </div>
  );
}

function RoomBadge({ name }: { name: string }) {
  return (
    <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-lilac-100 text-xs font-semibold text-lilac-700">
      {name.slice(0, 2)}
    </span>
  );
}

function Pill({ tone, children }: { tone: "ready" | "attention" | "neutral" | "lilac" | "action"; children: React.ReactNode }) {
  const bg = { ready: "bg-status-readyBg", attention: "bg-status-attentionBg", neutral: "bg-charcoal/[0.06]", lilac: "bg-lilac-100", action: "bg-status-actionBg" }[tone];
  const dot = { ready: "bg-status-ready", attention: "bg-status-attention", neutral: "bg-charcoal/40", lilac: "bg-lilac-600", action: "bg-status-action" }[tone];
  return (
    <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium text-charcoal", bg)}>
      <span aria-hidden="true" className={cn("h-1.5 w-1.5 shrink-0 rounded-full", dot)} />
      {children}
    </span>
  );
}

/* ------------------------------ Today ------------------------------ */

function TodayView({ onOpen }: { onOpen: (tab: TabId) => void }) {
  const [roomId, setRoomId] = useState("tui");
  const room = SAMPLE_ROOMS.find((r) => r.id === roomId)!;
  const shifts = TODAY_SHIFTS.filter((s) => s.roomId === roomId);
  const away = TODAY_AWAY.filter((a) => a.roomId === roomId);
  const totalBooked = SAMPLE_ROOMS.reduce((n, r) => n + r.booked, 0);

  return (
    <div>
      <ViewHeader title="Good morning" />

      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-charcoal/10 bg-charcoal/10 lg:grid-cols-4">
        <MiniMetric label="Children booked" value={String(totalBooked)} note="From enrolment schedules" />
        <MiniMetric label="Staff rostered" value={String(TODAY_SHIFTS.length)} note="1 away · cover arranged" />
        <MiniMetric label="Rooms operating" value="3 of 3" note="With bookings or staff today" />
        <MiniMetric label="Needs attention" value="2" note="Nothing urgent" />
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-[1fr_1fr]">
        <section aria-label="Rooms today">
          <h4 className="mb-2 text-sm font-semibold text-charcoal">Rooms today</h4>
          <ul className="divide-y divide-charcoal/10 overflow-hidden rounded-2xl border border-charcoal/10 bg-white">
            {SAMPLE_ROOMS.map((r) => {
              const on = TODAY_SHIFTS.filter((s) => s.roomId === r.id);
              const cover = on.find((s) => s.coveringFor);
              const selected = r.id === roomId;
              return (
                <li key={r.id}>
                  <button
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setRoomId(r.id)}
                    data-room={r.name}
                    className={cn(
                      "flex min-h-[44px] w-full items-center gap-3 px-4 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-lilac-700",
                      selected ? "bg-lilac-50" : "hover:bg-lilac-50/60"
                    )}
                  >
                    <RoomBadge name={r.name} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-charcoal">{r.name}</span>
                      <span className="block text-sm text-charcoal/70">
                        {r.ages} · {r.booked} booked · {on.length} staff
                      </span>
                      {cover && (
                        <span className="mt-1 block sm:hidden">
                          <Pill tone="lilac">Cover arranged</Pill>
                        </span>
                      )}
                    </span>
                    {cover && (
                      <span className="hidden sm:block">
                        <Pill tone="lilac">Cover arranged</Pill>
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>

        <section aria-live="polite" aria-label={`Who's in ${room.name} today`} data-room-detail={room.name}>
          <h4 className="mb-2 text-sm font-semibold text-charcoal">Who&apos;s in {room.name} today</h4>
          <div className="rounded-2xl border border-charcoal/10 bg-white">
            <ul className="divide-y divide-charcoal/10">
              {shifts.map((s) => (
                <li key={s.staff} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3">
                  <span className="text-sm font-semibold text-charcoal">{s.staff}</span>
                  <span className="text-sm text-charcoal/70">
                    {s.start} – {s.end}
                  </span>
                  {s.coveringFor && <Pill tone="lilac">Covering for {s.coveringFor}</Pill>}
                </li>
              ))}
            </ul>
            {away.map((a) => (
              <p key={a.staff} className="border-t border-charcoal/10 px-4 py-3 text-sm text-charcoal/70">
                <span className="font-medium text-charcoal">{a.staff}</span> is away today ({a.reason.toLowerCase()}).
              </p>
            ))}
          </div>
        </section>
      </div>

      <section aria-label="Needs attention" className="mt-5">
        <h4 className="mb-2 text-sm font-semibold text-charcoal">Needs attention</h4>
        <ul className="divide-y divide-charcoal/10 overflow-hidden rounded-2xl border border-charcoal/10 bg-white">
          <AttentionRow
            tone="attention"
            title="Kererū room check isn't signed off"
            detail="Saved by Tama at 8:40am · 2 items not checked"
            action="Open room checks"
            onClick={() => onOpen("checks")}
          />
          <AttentionRow
            tone="lilac"
            title={`Order list goes out ${NEXT_ORDER_DAY}`}
            detail={`${ORDER_ITEMS.length} requests so far from 3 rooms`}
            action="Open order list"
            onClick={() => onOpen("orders")}
          />
        </ul>
      </section>
    </div>
  );
}

function MiniMetric({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="bg-white px-4 py-3">
      <p className="text-sm text-charcoal/70">{label}</p>
      <p className="mt-1 text-2xl font-semibold leading-none tracking-tight text-charcoal">{value}</p>
      <p className="mt-1.5 text-xs text-charcoal/70">{note}</p>
    </div>
  );
}

function AttentionRow({ tone, title, detail, action, onClick }: { tone: "attention" | "lilac"; title: string; detail: string; action: string; onClick: () => void }) {
  return (
    <li className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center">
      <span aria-hidden="true" className={cn("hidden h-2 w-2 shrink-0 rounded-full sm:block", tone === "attention" ? "bg-status-attention" : "bg-lilac-400")} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2 text-sm font-semibold text-charcoal">
          <span aria-hidden="true" className={cn("h-2 w-2 shrink-0 rounded-full sm:hidden", tone === "attention" ? "bg-status-attention" : "bg-lilac-400")} />
          {title}
        </span>
        <span className="block text-sm text-charcoal/70">{detail}</span>
      </span>
      <button type="button" onClick={onClick} className="btn-secondary min-h-[44px] w-full text-sm sm:w-auto">
        {action}
      </button>
    </li>
  );
}

/* ------------------------------ Roster ----------------------------- */

function RosterView() {
  const [day, setDay] = useState<WeekDay>("Thu");
  const [coverOpen, setCoverOpen] = useState(false);
  const [choice, setChoice] = useState<string>("");
  const [cover, setCover] = useState<string | null>(null);

  const shifts = WEEK_ROSTER[day];
  const gapUnfilled = day === FRIDAY_GAP.day && !cover;

  return (
    <div>
      <ViewHeader title="Weekly roster" sub={<span className="text-charcoal/70">· Week of 9 March</span>} />

      <div role="group" aria-label="Choose a day" className="flex flex-wrap gap-2">
        {WEEK_DAYS.map((d) => (
          <button
            key={d}
            type="button"
            aria-pressed={day === d}
            onClick={() => setDay(d)}
            className={cn(
              "relative min-h-[44px] min-w-[3.5rem] rounded-xl border px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/40",
              day === d ? "border-charcoal bg-charcoal text-white" : "border-charcoal/15 bg-white text-charcoal hover:bg-lilac-50"
            )}
          >
            {d}
            {d === "Thu" && <span className="ml-1 text-xs opacity-75">(today)</span>}
            {d === FRIDAY_GAP.day && !cover && (
              <span aria-label="needs cover" className="absolute -right-1 -top-1 h-3 w-3 rounded-full border-2 border-white bg-status-attention" />
            )}
          </button>
        ))}
      </div>

      <div className="mt-4 grid gap-3 md:grid-cols-3">
        {SAMPLE_ROOMS.map((r) => {
          const inRoom = shifts.filter((s) => s.roomId === r.id);
          const isGapRoom = day === FRIDAY_GAP.day && r.id === FRIDAY_GAP.roomId;
          return (
            <section key={r.id} aria-label={`${r.name} on ${day}`} data-roster-room={r.name} className="rounded-2xl border border-charcoal/10 bg-white p-3">
              <div className="flex items-center gap-2 px-1 pb-2">
                <RoomBadge name={r.name} />
                <div>
                  <p className="text-sm font-semibold text-charcoal">{r.name}</p>
                  <p className="text-xs text-charcoal/70">{r.ages}</p>
                </div>
              </div>
              <ul className="space-y-1.5">
                {inRoom.map((s) => (
                  <li key={s.staff} className="rounded-lg bg-lilac-50 px-3 py-2">
                    <p className="text-sm font-medium text-charcoal">{s.staff}</p>
                    <p className="text-xs text-charcoal/70">
                      {s.start} – {s.end}
                    </p>
                    {s.coveringFor && (
                      <p className="mt-1">
                        <Pill tone="lilac">Covering for {s.coveringFor}</Pill>
                      </p>
                    )}
                  </li>
                ))}
                {isGapRoom && cover && (
                  <li className="rounded-lg bg-status-readyBg px-3 py-2" data-cover-filled>
                    <p className="text-sm font-medium text-charcoal">{cover}</p>
                    <p className="text-xs text-charcoal/70">
                      {FRIDAY_GAP.start} – {FRIDAY_GAP.end}
                    </p>
                    <p className="mt-1">
                      <Pill tone="ready">Covering for Sophie</Pill>
                    </p>
                  </li>
                )}
                {isGapRoom && gapUnfilled && (
                  <li className="rounded-lg border border-dashed border-status-attention/60 bg-status-attentionBg/60 px-3 py-2" data-cover-gap>
                    <p className="text-sm font-medium text-charcoal">Needs cover</p>
                    <p className="text-xs text-charcoal/70">
                      {FRIDAY_GAP.start} – {FRIDAY_GAP.end} · {FRIDAY_GAP.reason}
                    </p>
                    {!coverOpen && (
                      <button type="button" onClick={() => setCoverOpen(true)} className="btn-primary mt-2 min-h-[44px] w-full text-sm">
                        Arrange cover
                      </button>
                    )}
                  </li>
                )}
              </ul>
            </section>
          );
        })}
      </div>

      {day === FRIDAY_GAP.day && coverOpen && !cover && (
        <div className="mt-4 rounded-2xl border border-charcoal/10 bg-white p-4" data-cover-panel>
          <p className="text-sm font-semibold text-charcoal">Who&apos;s covering Kererū, Friday {FRIDAY_GAP.start} – {FRIDAY_GAP.end}?</p>
          <p className="mt-0.5 text-sm text-charcoal/70">People on leave can&apos;t be chosen. Anyone already rostered is flagged so you can check.</p>
          <div role="radiogroup" aria-label="Who's covering" className="mt-3 grid gap-2 sm:grid-cols-2">
            {FRIDAY_COVER_OPTIONS.map((o) => {
              const blocked = o.state === "blocked";
              return (
                <button
                  key={o.staff}
                  type="button"
                  role="radio"
                  aria-checked={choice === o.staff}
                  disabled={blocked}
                  onClick={() => setChoice(o.staff)}
                  className={cn(
                    "flex min-h-[44px] items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/40 disabled:cursor-not-allowed disabled:opacity-60",
                    choice === o.staff ? "border-charcoal bg-lilac-50" : "border-charcoal/15 bg-white hover:bg-lilac-50/60"
                  )}
                >
                  <span>
                    <span className="block font-medium text-charcoal">{o.staff}</span>
                    <span className="block text-xs text-charcoal/70">{o.note}</span>
                  </span>
                  {o.state === "check" && <Pill tone="attention">Check</Pill>}
                  {blocked && <Pill tone="neutral">Unavailable</Pill>}
                </button>
              );
            })}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" disabled={!choice} onClick={() => setCover(choice)} className="btn-primary min-h-[44px]">
              Save cover
            </button>
            <button type="button" onClick={() => setCoverOpen(false)} className="btn-ghost min-h-[44px]">
              Cancel
            </button>
          </div>
        </div>
      )}

      {cover && day === FRIDAY_GAP.day && (
        <p className="mt-4 rounded-xl bg-status-readyBg px-4 py-3 text-sm text-charcoal" role="status">
          {cover} is now covering Kererū on Friday afternoon. Everyone sees the same roster, so there&apos;s no second copy to update.
        </p>
      )}
    </div>
  );
}

/* --------------------------- Room checks --------------------------- */

function ChecksView() {
  const [checks, setChecks] = useState<SampleRoomCheck[]>(() => ROOM_CHECKS.map((c) => ({ ...c, items: c.items.map((i) => ({ ...i })) })));
  const [open, setOpen] = useState<string>("kereru");

  const toggle = (roomId: string, itemId: string) =>
    setChecks((cs) => cs.map((c) => (c.roomId !== roomId || c.state === "signed_off" ? c : { ...c, items: c.items.map((i) => (i.id === itemId ? { ...i, done: !i.done } : i)) })));
  const signOff = (roomId: string) => setChecks((cs) => cs.map((c) => (c.roomId === roomId ? { ...c, state: "signed_off", by: "You", time: "just now" } : c)));

  const signedOff = checks.filter((c) => c.state === "signed_off").length;

  return (
    <div>
      <ViewHeader title="Room checks" sub={<span className="text-charcoal/70">· {signedOff} of {checks.length} rooms signed off</span>} />
      <ul className="divide-y divide-charcoal/10 overflow-hidden rounded-2xl border border-charcoal/10 bg-white">
        {checks.map((c) => {
          const room = SAMPLE_ROOMS.find((r) => r.id === c.roomId)!;
          const left = c.items.filter((i) => !i.done).length;
          const isOpen = open === c.roomId;
          return (
            <li key={c.roomId} data-check-room={room.name} data-check-state={c.state}>
              <div className="flex flex-wrap items-center gap-3 px-4 py-3">
                <RoomBadge name={room.name} />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-charcoal">{room.name}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    {c.state === "signed_off" ? <Pill tone="ready">Signed off</Pill> : <Pill tone="attention">Saved · not signed off</Pill>}
                    {c.state !== "signed_off" && left > 0 && (
                      <span className="rounded-md bg-status-attentionBg px-1.5 py-0.5 text-xs text-charcoal">
                        {left} item{left === 1 ? "" : "s"} not checked
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-sm text-charcoal/70">
                    By {c.by} · {c.time}
                  </p>
                </div>
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpen(isOpen ? "" : c.roomId)}
                  className={cn("min-h-[44px] shrink-0", c.state === "signed_off" ? "btn-secondary" : "btn-primary")}
                >
                  {isOpen ? "Close" : c.state === "signed_off" ? "View" : "Continue"}
                </button>
              </div>
              {isOpen && (
                <div className="border-t border-charcoal/10 bg-canvas/60 px-4 py-3">
                  <ul className="space-y-1">
                    {c.items.map((i) => (
                      <li key={i.id}>
                        <label className={cn("flex min-h-[44px] items-center gap-3 rounded-lg px-2", c.state === "signed_off" ? "cursor-default" : "cursor-pointer hover:bg-white")}>
                          <input
                            type="checkbox"
                            checked={i.done}
                            disabled={c.state === "signed_off"}
                            onChange={() => toggle(c.roomId, i.id)}
                            className="h-5 w-5 shrink-0 accent-[#292735]"
                          />
                          <span className={cn("text-sm", i.done ? "text-charcoal" : "font-medium text-charcoal")}>{i.label}</span>
                          {!i.done && <span className="ml-auto text-xs text-status-attention">Not checked</span>}
                        </label>
                      </li>
                    ))}
                  </ul>
                  {c.state !== "signed_off" && (
                    <div className="mt-3 flex flex-wrap items-center gap-3">
                      <button type="button" disabled={left > 0} onClick={() => signOff(c.roomId)} className="btn-primary min-h-[44px]">
                        Sign off {room.name}
                      </button>
                      {left > 0 && <span className="text-sm text-charcoal/70">Tick every item to sign off.</span>}
                    </div>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {signedOff === checks.length && (
        <p role="status" className="mt-4 rounded-xl bg-status-readyBg px-4 py-3 text-sm text-charcoal">
          All three rooms are signed off for today. The record shows who checked each room and when.
        </p>
      )}
    </div>
  );
}

/* ---------------------------- Order list --------------------------- */

function OrdersView() {
  const [items, setItems] = useState<OrderItem[]>(ORDER_ITEMS);
  const [room, setRoom] = useState<string>("tui");
  const [justAdded, setJustAdded] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const add = (q: (typeof QUICK_ADD)[number]) => {
    const roomId = room === "centre" ? null : room;
    const dup = items.find((i) => i.name === q.name && i.roomId === roomId);
    if (dup) {
      setJustAdded(dup.id);
      setNote(`${q.short} for ${roomName(roomId)} is already on the list.`);
      return;
    }
    const id = `new-${items.length + 1}`;
    setItems((xs) => [...xs, { id, name: q.name, qty: q.qty, roomId, addedBy: "You" }]);
    setJustAdded(id);
    setNote(`${q.short} added for ${roomName(roomId)}.`);
  };

  const rooms = new Set(items.map((i) => i.roomId ?? "centre")).size;

  return (
    <div>
      <ViewHeader title="Order list" sub={<span className="text-charcoal/70">· goes out {NEXT_ORDER_DAY}</span>} />

      <div className="rounded-2xl border border-charcoal/10 bg-white p-4">
        <p className="text-sm font-semibold text-charcoal">Add to the next order</p>
        <div role="group" aria-label="Which room is asking?" className="mt-2 flex flex-wrap gap-2">
          {[...SAMPLE_ROOMS.map((r) => ({ id: r.id, name: r.name })), { id: "centre", name: "Whole centre" }].map((r) => (
            <button
              key={r.id}
              type="button"
              aria-pressed={room === r.id}
              onClick={() => setRoom(r.id)}
              className={cn(
                "min-h-[44px] rounded-xl border px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/40",
                room === r.id ? "border-lilac-600 bg-lilac-100 text-charcoal" : "border-charcoal/15 bg-white text-charcoal hover:bg-lilac-50"
              )}
            >
              {r.name}
            </button>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {QUICK_ADD.map((q) => (
            <button key={q.short} type="button" onClick={() => add(q)} className="btn-primary min-h-[44px]">
              + {q.short}
            </button>
          ))}
        </div>
        {note && (
          <p role="status" className="mt-3 text-sm text-charcoal/80" data-order-note>
            {note}
          </p>
        )}
      </div>

      <div className="mt-4 overflow-hidden rounded-2xl border border-charcoal/10 bg-white">
        <p className="border-b border-charcoal/10 px-4 py-2.5 text-sm text-charcoal/70">
          {items.length} items from {rooms} {rooms === 1 ? "place" : "places"}
        </p>
        <ul className="divide-y divide-charcoal/10">
          {items.map((i) => (
            <li key={i.id} data-order-item={i.name} className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 transition-colors", justAdded === i.id && "bg-lilac-50")}>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-charcoal">
                  {i.name}
                  <span className="ml-1.5 rounded-md bg-lilac-50 px-1.5 py-0.5 text-xs font-medium text-lilac-700" data-room-tag>
                    {roomName(i.roomId)}
                  </span>
                </span>
                <span className="block text-xs text-charcoal/70">
                  Requested by {i.addedBy}
                  {justAdded === i.id && i.addedBy === "You" ? " · just now" : ""}
                </span>
              </span>
              <span className="text-sm text-charcoal">{i.qty}</span>
            </li>
          ))}
        </ul>
      </div>
      <p className="mt-3 text-sm text-charcoal/70">Adding to the list doesn&apos;t place an order. You send the list to your supplier when you&apos;re ready.</p>
    </div>
  );
}
