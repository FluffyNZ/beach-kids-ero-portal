"use client";

// The homepage product tour: five tabs, each with one workflow a visitor
// can click through, plus the rest of that area listed so it's easy to
// discover. Runs entirely in the browser on the fictional data in
// sample-centre.ts — no requests, no sign-in, nothing saved.

import { useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { Panel, Pill, RoomBadge, Segmented, Tag, focusRing } from "./site-ui";
import {
  CHILD,
  ENQUIRY,
  FAMILY,
  INVOICE_LINES,
  INVOICE_TOTAL,
  OPS_MORE,
  PLANNER,
  ROOMS,
  SAMPLE_CENTRE,
  SUNBLOCK_CHART,
  TEMPLATES,
  TUI_COVER_OPTIONS,
  WEEK,
  WEEK_STAFF,
  adultsNeeded,
} from "./sample-centre";

type TabId = "children" | "staff" | "fees" | "ops" | "comms";
type More = { label: string; body: string };

const TABS: { id: TabId; label: string; title: string; intro: string; steps: string[]; more: More[] }[] = [
  {
    id: "children",
    label: "Children & whānau",
    title: "Everything about a child, in one profile",
    intro: "Bookings, contacts, health information, allergies, permissions and invoices sit together, so a kaiako can check something in seconds.",
    steps: ["Kererū is walking to the library at 10am. Check Ava's permission.", "Open the room's sunblock chart, with each child's own instructions."],
    more: [
      { label: "Bookings", body: "Each child's regular days and hours, which also drive fee estimates." },
      { label: "Contacts & pickup", body: "Who can collect, who to call in an emergency, and anyone who mustn't collect." },
      { label: "Attendance", body: "Mark who's in and confirm the week's hours." },
      { label: "Enrolment details", body: "NSN, start date and enrolment schedule in the child's record." },
    ],
  },
  {
    id: "staff",
    label: "Staff & rostering",
    title: "Sort cover before the doors open",
    intro: "When someone's away, see which room is short, choose who covers and keep ratios right. The weekly roster updates for everyone.",
    steps: ["Grace has called in sick. Tūī is below ratio.", "Arrange cover from people who are free, then check the week."],
    more: [
      { label: "Leave", body: "Leave requests and approvals, shown on the roster." },
      { label: "Room ratios", body: "Children booked against adults rostered, room by room." },
      { label: "Roster history", body: "Look back at past weeks to see who worked when." },
      { label: "Qualifications", body: "Qualifications and certificates, with review dates." },
      { label: "Staff documents", body: "Safety checks, contracts and other documents on each staff profile." },
    ],
  },
  {
    id: "fees",
    label: "Fees & finance",
    title: "From booking to family statement",
    intro: "Follow a family's week from booked hours to confirmed attendance, invoice and statement. Estimated fees stay separate from money received.",
    steps: ["Step through the Thompson whānau's week.", "Approve the Xero payment match to credit the family."],
    more: [
      { label: "20 Hours ECE", body: "Funded hours worked out from each child's attendance and agreement." },
      { label: "WINZ subsidies", body: "Childcare Subsidy amounts shown on the family's invoice." },
      { label: "Family balances", body: "What each family has been invoiced and what they've paid." },
      { label: "Statements", body: "Family statements you can review before sending." },
    ],
  },
  {
    id: "ops",
    label: "Operations, safety & compliance",
    title: "From a room check to the Audit Pack",
    intro: "A problem found on the morning check becomes a follow-up with an owner. Once it's fixed, the record and evidence are ready for review.",
    steps: ["Kererū's check found a loose paling. Follow it through.", "Tick off the fix, then see it land in the Audit Pack."],
    more: OPS_MORE.map((m) => ({ label: m.label, body: m.body })),
  },
  {
    id: "comms",
    label: "Communication & marketing",
    title: "Family email, enquiries and your posts",
    intro: "Email families and staff, reply to enquiries with a template, keep the business inbox separate and plan your posts.",
    steps: ["Reply to a new enquiry using a template.", "Switch to the marketing planner to see this week's posts and ideas."],
    more: [
      { label: "Family email", body: "Email one family, a room or the whole centre." },
      { label: "Staff email", body: "Messages to the team, kept apart from families." },
      { label: "Templates", body: "Reusable replies and notices you can edit before sending." },
      { label: "Business inbox", body: "A separate shared inbox for suppliers, accounts and everything else." },
    ],
  },
];

export function ProductPreview() {
  const [tab, setTab] = useState<TabId>("children");
  const [reset, setReset] = useState(0);
  const [more, setMore] = useState<string | null>(null);
  const refs = useRef<Partial<Record<TabId, HTMLButtonElement | null>>>({});
  const active = TABS.find((t) => t.id === tab)!;

  const choose = (id: TabId, focus = false) => {
    setTab(id);
    setMore(null);
    if (focus) refs.current[id]?.focus();
  };
  const onKey = (e: React.KeyboardEvent) => {
    const i = TABS.findIndex((t) => t.id === tab);
    const n = { ArrowRight: (i + 1) % TABS.length, ArrowLeft: (i - 1 + TABS.length) % TABS.length, Home: 0, End: TABS.length - 1 }[e.key];
    if (n !== undefined) {
      e.preventDefault();
      choose(TABS[n].id, true);
    }
  };
  const moreItem = active.more.find((m) => m.label === more);

  return (
    <div data-product-tour>
      <div role="tablist" aria-label="Product tour" onKeyDown={onKey} className="grid grid-cols-2 gap-2 lg:flex lg:flex-wrap lg:justify-center">
        {TABS.map((t, i) => (
          <button
            key={t.id}
            ref={(el) => {
              refs.current[t.id] = el;
            }}
            type="button"
            role="tab"
            id={`tour-tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls="tour-panel"
            tabIndex={tab === t.id ? 0 : -1}
            onClick={() => choose(t.id)}
            className={cn(
              "min-h-[48px] rounded-xl border px-4 text-sm font-medium transition-colors",
              focusRing,
              i === TABS.length - 1 && "col-span-2",
              tab === t.id ? "border-charcoal bg-charcoal text-white" : "border-charcoal/15 bg-white text-charcoal hover:bg-lilac-50"
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div role="tabpanel" id="tour-panel" aria-labelledby={`tour-tab-${tab}`} className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)] lg:gap-10">
        <div className="lg:pt-2">
          <h3 className="text-2xl font-bold tracking-[-0.02em] text-charcoal [text-wrap:balance]">{active.title}</h3>
          <p className="mt-3 text-base leading-relaxed text-charcoal/80">{active.intro}</p>
          <p className="mt-6 text-sm font-semibold text-charcoal">Try it</p>
          <ol className="mt-2 space-y-2.5">
            {active.steps.map((s, i) => (
              <li key={s} className="flex gap-3 text-sm leading-relaxed text-charcoal/85">
                <span aria-hidden="true" className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-lilac-100 text-[0.7rem] font-semibold text-lilac-700">
                  {i + 1}
                </span>
                {s}
              </li>
            ))}
          </ol>
          <p className="mt-6 text-sm font-semibold text-charcoal">Also in {active.label}</p>
          <div className="mt-2 flex flex-wrap gap-1.5" data-tour-more>
            {active.more.map((m) => (
              <button
                key={m.label}
                type="button"
                aria-pressed={more === m.label}
                onClick={() => setMore(more === m.label ? null : m.label)}
                className={cn(
                  "min-h-[36px] rounded-full border px-3 text-sm transition-colors",
                  focusRing,
                  more === m.label ? "border-lilac-600 bg-lilac-100 text-charcoal" : "border-charcoal/15 bg-white text-charcoal/85 hover:bg-lilac-50"
                )}
              >
                {m.label}
              </button>
            ))}
          </div>
          <p aria-live="polite" className="mt-3 min-h-[2.75rem] text-sm text-charcoal/75" data-tour-more-note>
            {moreItem ? moreItem.body : null}
          </p>
        </div>

        <div className="min-w-0">
          <div className="overflow-hidden rounded-2xl border border-charcoal/10 bg-white shadow-[0_1px_2px_rgba(41,39,53,0.04),0_14px_36px_rgba(41,39,53,0.09)]">
            <div className="flex items-center justify-between gap-3 border-b border-charcoal/10 bg-canvas px-4 py-2">
              <span className="flex min-w-0 items-center gap-2 text-xs text-charcoal/70">
                <span aria-hidden="true" className="flex gap-1">
                  <span className="h-2.5 w-2.5 rounded-full bg-charcoal/15" />
                  <span className="h-2.5 w-2.5 rounded-full bg-charcoal/15" />
                  <span className="h-2.5 w-2.5 rounded-full bg-charcoal/15" />
                </span>
                <span className="ml-1 truncate">{SAMPLE_CENTRE} · fictional data</span>
              </span>
              <button type="button" onClick={() => setReset((r) => r + 1)} className={cn("shrink-0 rounded-md px-2 py-1 text-xs font-medium text-lilac-700 hover:bg-lilac-50", focusRing)}>
                Reset sample
              </button>
            </div>
            <div key={`${tab}-${reset}`} className="min-h-[34rem] bg-canvas/60 p-4 sm:p-5" data-tour-screen={tab}>
              {tab === "children" && <ChildrenScreen />}
              {tab === "staff" && <StaffScreen />}
              {tab === "fees" && <FeesScreen />}
              {tab === "ops" && <OpsScreen />}
              {tab === "comms" && <CommsScreen />}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Note({ tone = "ready", children }: { tone?: "ready" | "lilac" | "attention"; children: React.ReactNode }) {
  const bg = { ready: "bg-status-readyBg", lilac: "bg-lilac-100", attention: "bg-status-attentionBg" }[tone];
  return (
    <p role="status" className={cn("rounded-xl px-4 py-3 text-sm text-charcoal", bg)}>
      {children}
    </p>
  );
}

function Stepper({ steps, step, onStep }: { steps: string[]; step: number; onStep: (n: number) => void }) {
  return (
    <ol className="grid grid-cols-2 gap-1.5 sm:grid-cols-4" aria-label="Steps">
      {steps.map((s, i) => (
        <li key={s}>
          <button
            type="button"
            aria-current={step === i ? "step" : undefined}
            onClick={() => onStep(i)}
            className={cn(
              "flex min-h-[44px] w-full items-center gap-2 rounded-xl border px-2.5 text-left text-xs font-medium transition-colors sm:text-[0.8rem]",
              focusRing,
              step === i ? "border-charcoal bg-white text-charcoal" : i < step ? "border-transparent bg-lilac-100 text-charcoal" : "border-charcoal/10 bg-white/60 text-charcoal/65 hover:bg-white"
            )}
          >
            <span className={cn("flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[0.65rem] font-semibold", step === i ? "bg-charcoal text-white" : "bg-lilac-100 text-lilac-700")}>{i + 1}</span>
            {s}
          </button>
        </li>
      ))}
    </ol>
  );
}

function StepNav({ step, last, onStep, nextLabel }: { step: number; last: number; onStep: (n: number) => void; nextLabel?: string }) {
  return (
    <div className="mt-4 flex flex-wrap gap-2">
      {step > 0 && (
        <button type="button" onClick={() => onStep(step - 1)} className="btn-secondary min-h-[44px]">
          Back
        </button>
      )}
      {step < last && (
        <button type="button" onClick={() => onStep(step + 1)} className="btn-primary min-h-[44px]" data-step-next>
          {nextLabel ?? "Next step"}
        </button>
      )}
    </div>
  );
}

/* ------------------------- Children & whānau ------------------------- */

type ChildTab = "bookings" | "contacts" | "health" | "permissions" | "invoices";

function ChildrenScreen() {
  const [sub, setSub] = useState<ChildTab>("permissions");
  const [chart, setChart] = useState(false);

  if (chart) {
    return (
      <div data-sunblock-chart>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-lg font-semibold tracking-tight text-charcoal">Kererū sunblock chart</p>
            <p className="text-sm text-charcoal/70">Thursday 12 March · from each child&apos;s permissions</p>
          </div>
          <button type="button" onClick={() => setChart(false)} className="btn-secondary min-h-[44px]">
            Back to Ava&apos;s profile
          </button>
        </div>
        <div className="mt-4 overflow-x-auto rounded-2xl border border-charcoal/10 bg-white">
          <table className="w-full min-w-[30rem] text-left text-sm">
            <thead className="border-b border-charcoal/10 text-xs text-charcoal/65">
              <tr>
                <th className="px-3 py-2 font-medium">Child</th>
                <th className="px-3 py-2 font-medium">Instructions</th>
                <th className="px-2 py-2 text-center font-medium">10am</th>
                <th className="px-2 py-2 text-center font-medium">1pm</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-charcoal/10">
              {SUNBLOCK_CHART.map((c) => (
                <tr key={c.child} className={c.child === "Ava T." ? "bg-lilac-50" : undefined}>
                  <td className="whitespace-nowrap px-3 py-2.5 font-medium text-charcoal">{c.child}</td>
                  <td className="px-3 py-2.5 text-charcoal/85">{c.instructions}</td>
                  <td className="px-2 py-2.5 text-center">
                    <span aria-hidden="true" className="inline-block h-4 w-4 rounded border border-charcoal/30" />
                  </td>
                  <td className="px-2 py-2.5 text-center">
                    <span aria-hidden="true" className="inline-block h-4 w-4 rounded border border-charcoal/30" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-sm text-charcoal/70">Print it for the room wall, with a box for each application.</p>
      </div>
    );
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3">
        <span aria-hidden="true" className="flex h-12 w-12 items-center justify-center rounded-full bg-lilac-100 text-sm font-semibold text-lilac-700">
          AT
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-lg font-semibold tracking-tight text-charcoal">{CHILD.name}</p>
          <p className="text-sm text-charcoal/70">
            {CHILD.room} · {CHILD.age}
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Pill tone="attention">Allergy: kiwifruit</Pill>
          <Pill tone="lilac">{CHILD.funding}</Pill>
        </div>
      </div>

      <Segmented
        className="mt-4"
        label="Ava's profile"
        value={sub}
        onChange={setSub}
        options={[
          { id: "bookings", label: "Bookings" },
          { id: "contacts", label: "Contacts" },
          { id: "health", label: "Health" },
          { id: "permissions", label: "Permissions" },
          { id: "invoices", label: "Invoices" },
        ]}
      />

      <div className="mt-4" data-child-section={sub}>
        {sub === "bookings" && (
          <Panel title="Regular bookings" aside={<Tag tone="lilac">24 hours a week</Tag>}>
            <ul className="divide-y divide-charcoal/10 text-sm">
              {CHILD.bookings.map((b) => (
                <li key={b.day} className="flex justify-between px-4 py-2.5">
                  <span className="font-medium text-charcoal">{b.day}</span>
                  <span className="text-charcoal/80">{b.hours}</span>
                </li>
              ))}
            </ul>
          </Panel>
        )}
        {sub === "contacts" && (
          <Panel title="Contacts">
            <ul className="divide-y divide-charcoal/10 text-sm">
              {CHILD.contacts.map((c) => (
                <li key={c.name} className="flex flex-wrap items-center gap-2 px-4 py-2.5">
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium text-charcoal">{c.name}</span>
                    <span className="block text-charcoal/70">{c.role}</span>
                  </span>
                  {c.pickup && <Tag tone="ready">Can collect</Tag>}
                  {c.emergency && <Tag>Emergency contact</Tag>}
                </li>
              ))}
            </ul>
          </Panel>
        )}
        {sub === "health" && (
          <div className="space-y-3">
            <Panel title="Allergies">
              {CHILD.health.allergies.map((a) => (
                <div key={a.name} className="px-4 py-3 text-sm">
                  <p className="font-medium text-charcoal">{a.name}</p>
                  <p className="mt-0.5 text-charcoal/80">{a.detail}</p>
                </div>
              ))}
            </Panel>
            <Panel title="Medical">
              <p className="px-4 py-3 text-sm text-charcoal/80">
                {CHILD.health.medical} Doctor: {CHILD.health.doctor}.
              </p>
            </Panel>
          </div>
        )}
        {sub === "permissions" && (
          <div className="space-y-3">
            <Note tone="ready">
              <b className="font-semibold">Library walk at 10am:</b> Ava has a Yes for walks and outings.
            </Note>
            <Panel title="Permissions">
              <ul className="divide-y divide-charcoal/10 text-sm">
                {CHILD.permissions.map((p) => (
                  <li key={p.id} data-permission={p.id} className={cn("flex items-start gap-3 px-4 py-2.5", p.id === "walks" && "bg-status-readyBg/50")}>
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium text-charcoal">{p.label}</span>
                      <span className="block text-charcoal/70">{p.note}</span>
                    </span>
                    {p.answer ? <Pill tone="ready">Yes</Pill> : <Pill tone="neutral">No</Pill>}
                  </li>
                ))}
              </ul>
            </Panel>
          </div>
        )}
        {sub === "invoices" && (
          <Panel title={`Invoices · ${FAMILY}`}>
            <ul className="divide-y divide-charcoal/10 text-sm">
              {CHILD.invoices.map((i) => (
                <li key={i.ref} className="flex flex-wrap items-center gap-2 px-4 py-2.5">
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium text-charcoal">{i.ref}</span>
                    <span className="block text-charcoal/70">{i.week}</span>
                  </span>
                  <span className="text-charcoal">{i.amount}</span>
                  <Tag tone="ready">{i.status}</Tag>
                </li>
              ))}
            </ul>
          </Panel>
        )}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3 rounded-2xl border border-charcoal/10 bg-white px-4 py-3">
        <RoomBadge name="Kererū" small />
        <p className="min-w-0 flex-1 text-sm text-charcoal/80">Hot day? Print Kererū&apos;s sunblock chart with each child&apos;s instructions.</p>
        <button type="button" onClick={() => setChart(true)} className="btn-primary min-h-[44px]" data-open-sunblock>
          Open sunblock chart
        </button>
      </div>
    </div>
  );
}

/* ------------------------- Staff & rostering ------------------------- */

function StaffScreen() {
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState("");
  const [cover, setCover] = useState<string | null>(null);

  const rostered: Record<string, number> = { piwakawaka: 3, tui: cover ? 2 : 1, kereru: 3 };

  return (
    <div className="space-y-4">
      {!cover ? (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-status-action/25 bg-status-actionBg px-4 py-3">
          <span className="min-w-0 flex-1 text-sm text-charcoal">
            <b className="font-semibold">Grace called in sick at 6:42am.</b> Tūī is one kaiako short, 7:30am – 3:30pm.
          </span>
          {!open && (
            <button type="button" onClick={() => setOpen(true)} className="btn-primary min-h-[44px]" data-arrange-cover>
              Arrange cover
            </button>
          )}
        </div>
      ) : (
        <Note>
          {cover} is covering Tūī for Grace, 7:30am – 3:30pm. The roster and today&apos;s ratios have updated.
        </Note>
      )}

      {open && !cover && (
        <Panel title="Who's covering Tūī?">
          <div className="p-4">
            <p className="text-sm text-charcoal/70">People on leave can&apos;t be chosen. Anyone already rostered is flagged so you can check.</p>
            <div role="radiogroup" aria-label="Who's covering" className="mt-3 grid gap-2 sm:grid-cols-2">
              {TUI_COVER_OPTIONS.map((o) => (
                <button
                  key={o.name}
                  type="button"
                  role="radio"
                  aria-checked={choice === o.name}
                  disabled={o.state === "blocked"}
                  onClick={() => setChoice(o.name)}
                  className={cn(
                    "flex min-h-[48px] items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-60",
                    focusRing,
                    choice === o.name ? "border-charcoal bg-lilac-50" : "border-charcoal/15 bg-white hover:bg-lilac-50/60"
                  )}
                >
                  <span>
                    <span className="block font-medium text-charcoal">{o.name}</span>
                    <span className="block text-xs text-charcoal/70">{o.note}</span>
                  </span>
                  {o.state === "check" && <Pill tone="attention">Check</Pill>}
                  {o.state === "blocked" && <Pill>On leave</Pill>}
                </button>
              ))}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" disabled={!choice} onClick={() => setCover(choice)} className="btn-primary min-h-[44px]">
                Save cover
              </button>
              <button type="button" onClick={() => setOpen(false)} className="btn-ghost min-h-[44px]">
                Cancel
              </button>
            </div>
          </div>
        </Panel>
      )}

      <Panel title="Room ratios today" aside={<span className="text-xs text-charcoal/65">Under 2s 1:5 · over 2s 1:10</span>}>
        <ul className="divide-y divide-charcoal/10">
          {ROOMS.map((r) => {
            const need = adultsNeeded(r.id);
            const ok = rostered[r.id] >= need;
            return (
              <li key={r.id} data-ratio-room={r.name} data-ratio-ok={ok} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
                <RoomBadge name={r.name} small />
                <span className="min-w-0 flex-1 text-sm">
                  <span className="block font-medium text-charcoal">{r.name}</span>
                  <span className="block text-charcoal/70">
                    {r.booked} children · {rostered[r.id]} of {need} kaiako needed
                  </span>
                </span>
                {ok ? <Pill tone="ready">Ratio met</Pill> : <Pill tone="action">Short 1</Pill>}
              </li>
            );
          })}
        </ul>
      </Panel>

      <Panel title="Weekly roster · week of 9 March">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[34rem] text-left text-xs">
            <thead className="border-b border-charcoal/10 text-charcoal/65">
              <tr>
                <th className="px-3 py-2 font-medium">Kaiako</th>
                {WEEK.map((d) => (
                  <th key={d} className={cn("px-2 py-2 font-medium", d === "Thu" && "bg-lilac-50 text-charcoal")}>
                    {d}
                    {d === "Thu" && " (today)"}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-charcoal/10">
              {[...WEEK_STAFF, ...(cover ? [{ name: cover, room: "Tūī", days: ["", "", "", "7:30–3:30 · cover", ""] }] : [])].map((s) => (
                <tr key={s.name}>
                  <td className="whitespace-nowrap px-3 py-2">
                    <span className="block font-medium text-charcoal">{s.name}</span>
                    <span className="block text-charcoal/60">{s.room}</span>
                  </td>
                  {s.days.map((d, i) => (
                    <td key={i} className={cn("whitespace-nowrap px-2 py-2", WEEK[i] === "Thu" && "bg-lilac-50/70")}>
                      {d.includes("leave") ? <Tag tone={d.startsWith("Sick") ? "action" : "neutral"}>{d}</Tag> : d.includes("cover") ? <Tag tone="ready">{d}</Tag> : <span className="text-charcoal/85">{d || "–"}</span>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}

/* --------------------------- Fees & finance -------------------------- */

function FeesScreen() {
  const [step, setStep] = useState(0);
  const [matched, setMatched] = useState(false);
  const steps = ["Booking", "Attendance", "Invoice", "Statement"];

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-lg font-semibold tracking-tight text-charcoal">{FAMILY}</p>
        <p className="text-sm text-charcoal/70">Ava (3) and Leo (1) · week of 9 March</p>
      </div>
      <Stepper steps={steps} step={step} onStep={setStep} />

      <div className="mt-4" data-fees-step={step}>
        {step === 0 && (
          <div className="space-y-3">
            <Panel title="Bookings this week">
              <ul className="divide-y divide-charcoal/10 text-sm">
                <li className="flex justify-between px-4 py-2.5">
                  <span className="font-medium text-charcoal">Ava · Mon to Wed, 8am – 4pm</span>
                  <span className="text-charcoal/80">24 hours</span>
                </li>
                <li className="flex justify-between px-4 py-2.5">
                  <span className="font-medium text-charcoal">Leo · Thu and Fri, 8am – 4pm</span>
                  <span className="text-charcoal/80">16 hours</span>
                </li>
              </ul>
            </Panel>
            <MoneyRow estimated matched={false} />
          </div>
        )}
        {step === 1 && (
          <div className="space-y-3">
            <Panel title="Confirmed attendance" aside={<Tag tone="ready">Confirmed Friday</Tag>}>
              <ul className="divide-y divide-charcoal/10 text-sm">
                <li className="flex justify-between px-4 py-2.5">
                  <span className="font-medium text-charcoal">Ava</span>
                  <span className="text-charcoal/80">24 of 24 hours</span>
                </li>
                <li className="flex justify-between px-4 py-2.5">
                  <span className="font-medium text-charcoal">Leo</span>
                  <span className="text-charcoal/80">16 of 16 hours</span>
                </li>
              </ul>
            </Panel>
            <Note tone="lilac">
              <b className="font-semibold">20 Hours ECE:</b> 18 of Ava&apos;s hours are funded (up to 6 a day), so 6 hours are charged.
            </Note>
          </div>
        )}
        {step === 2 && (
          <Panel title="INV-0142 · Thompson whānau" aside={<Tag>Draft for review</Tag>}>
            <ul className="divide-y divide-charcoal/10 text-sm">
              {INVOICE_LINES.map((l) => (
                <li key={l.label} className="flex items-start justify-between gap-3 px-4 py-2.5">
                  <span>
                    <span className="block text-charcoal">{l.label}</span>
                    {l.note && <span className="block text-xs text-charcoal/65">{l.note}</span>}
                  </span>
                  <span className="whitespace-nowrap text-charcoal">{l.amount}</span>
                </li>
              ))}
              <li className="flex justify-between px-4 py-3 font-semibold text-charcoal">
                <span>Total to pay</span>
                <span>{INVOICE_TOTAL}</span>
              </li>
            </ul>
          </Panel>
        )}
        {step === 3 && (
          <div className="space-y-3">
            <MoneyRow estimated={false} matched={matched} />
            <Panel title="From Xero · synced 13 March, 9:02am">
              <div className="px-4 py-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <span className="block font-medium text-charcoal">Deposit · H THOMPSON FEES</span>
                    <span className="block text-charcoal/70">13 March</span>
                  </span>
                  <span className="font-semibold text-charcoal">$146.00</span>
                </div>
                {!matched ? (
                  <div className="mt-3 rounded-xl border border-dashed border-lilac-600/40 bg-lilac-50 p-3">
                    <p className="text-charcoal">
                      Suggested match: <b className="font-semibold">INV-0142 · Thompson whānau · $146.00</b>
                    </p>
                    <p className="mt-0.5 text-charcoal/70">Nothing is credited until someone approves this.</p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button type="button" onClick={() => setMatched(true)} className="btn-primary min-h-[44px]" data-approve-match>
                        Approve match
                      </button>
                      <button type="button" className="btn-secondary min-h-[44px]">
                        Not this one
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="mt-3">
                    <Pill tone="ready">Matched to INV-0142 · approved by you</Pill>
                  </p>
                )}
              </div>
            </Panel>
            <p className="text-sm text-charcoal/70">Earlydesk reads transactions from Xero when you sync. A person approves each match before a family is credited.</p>
          </div>
        )}
      </div>
      <StepNav step={step} last={steps.length - 1} onStep={setStep} />
    </div>
  );
}

function MoneyRow({ estimated, matched }: { estimated: boolean; matched: boolean }) {
  return (
    <div className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-charcoal/10 bg-charcoal/10" data-money-row>
      <div className="bg-white px-4 py-3">
        <p className="text-sm text-charcoal/70">{estimated ? "Estimated fees" : "Invoiced"}</p>
        <p className="mt-1 text-2xl font-semibold leading-none tracking-tight text-charcoal">$146.00</p>
        <p className="mt-1.5">{estimated ? <Tag tone="attention">Estimate</Tag> : <Tag>INV-0142</Tag>}</p>
      </div>
      <div className="bg-white px-4 py-3">
        <p className="text-sm text-charcoal/70">Money received</p>
        <p className="mt-1 text-2xl font-semibold leading-none tracking-tight text-charcoal" data-received>
          {matched ? "$146.00" : "$0.00"}
        </p>
        <p className="mt-1.5">{matched ? <Tag tone="ready">Balance $0.00</Tag> : <Tag>Balance owing {estimated ? "–" : "$146.00"}</Tag>}</p>
      </div>
    </div>
  );
}

/* --------------------- Operations, safety & compliance --------------- */

function OpsScreen() {
  const [step, setStep] = useState(0);
  const [fixed, setFixed] = useState(false);
  const steps = ["Room check", "Follow-up", "Evidence", "Audit Pack"];

  return (
    <div>
      <Stepper steps={steps} step={step} onStep={setStep} />
      <div className="mt-4" data-ops-step={step}>
        {step === 0 && (
          <Panel title="Kererū daily check · 12 March" aside={<Pill tone="attention">Hazard found</Pill>}>
            <ul className="divide-y divide-charcoal/10 text-sm">
              {[
                ["Gates and doors latch properly", true],
                ["Sandpit raked and checked", true],
                ["Fence line checked", false],
                ["Cleaning products locked away", true],
              ].map(([l, ok]) => (
                <li key={l as string} className="flex items-start gap-3 px-4 py-2.5">
                  <span aria-hidden="true" className={cn("mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded text-[0.7rem] font-bold text-white", ok ? "bg-status-ready" : "bg-status-attention")}>
                    {ok ? "✓" : "!"}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-charcoal">{l}</span>
                    {!ok && <span className="block text-charcoal/75">Loose paling by the sandpit. Area coned off.</span>}
                  </span>
                </li>
              ))}
            </ul>
          </Panel>
        )}
        {step === 1 && (
          <div className="space-y-3">
            <Panel title="Hazard · loose fence paling" aside={fixed ? <Pill tone="ready">Resolved</Pill> : <Pill tone="action">Open</Pill>}>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2 px-4 py-3 text-sm">
                <dt className="text-charcoal/65">Room</dt>
                <dd className="text-charcoal">Kererū, by the sandpit</dd>
                <dt className="text-charcoal/65">Risk</dt>
                <dd>
                  <Tag tone="attention">Medium</Tag>
                </dd>
                <dt className="text-charcoal/65">In the meantime</dt>
                <dd className="text-charcoal">Area coned off</dd>
                <dt className="text-charcoal/65">Owner</dt>
                <dd className="text-charcoal">Tama · due Friday</dd>
              </dl>
            </Panel>
            <label className="flex min-h-[52px] cursor-pointer items-center gap-3 rounded-2xl border border-charcoal/10 bg-white px-4 text-sm">
              <input type="checkbox" checked={fixed} onChange={() => setFixed((f) => !f)} className="h-5 w-5 accent-[#292735]" data-fix-hazard />
              <span className="text-charcoal">Paling replaced and checked</span>
              {fixed && <span className="ml-auto text-xs text-charcoal/65">Tama · 13 March</span>}
            </label>
          </div>
        )}
        {step === 2 && (
          <Panel title="Evidence linked to this hazard">
            <ul className="divide-y divide-charcoal/10 text-sm">
              <li className="px-4 py-2.5 text-charcoal">Kererū daily check, 12 March</li>
              <li className="px-4 py-2.5 text-charcoal">Hazard record with risk, owner and fix</li>
              <li className="px-4 py-2.5 text-charcoal">{fixed ? "Photo of the repaired fence, 13 March" : <span className="text-charcoal/60">Photo of the repair (added once it&apos;s fixed)</span>}</li>
            </ul>
            <p className="border-t border-charcoal/10 px-4 py-3 text-sm text-charcoal/80">
              Filed in the Evidence Library against the ERO checklist&apos;s hazard management criterion.
            </p>
          </Panel>
        )}
        {step === 3 && (
          <Panel title="Audit Pack · March" aside={<Tag tone="lilac">Printable</Tag>}>
            <ul className="divide-y divide-charcoal/10 text-sm">
              {[
                ["Daily room checks", "All rooms, every day this month"],
                ["Hazard register", fixed ? "1 hazard found and resolved" : "1 open hazard"],
                ["Accidents and illness", "Records and follow-ups"],
                ["Emergency drills", "Fire drill, 4 March"],
                ["Evidence Library", "Linked to the ERO checklist"],
              ].map(([a, b]) => (
                <li key={a} className="flex flex-wrap justify-between gap-2 px-4 py-2.5">
                  <span className="font-medium text-charcoal">{a}</span>
                  <span className="text-charcoal/75">{b}</span>
                </li>
              ))}
            </ul>
          </Panel>
        )}
      </div>
      <StepNav step={step} last={steps.length - 1} onStep={setStep} />
    </div>
  );
}

/* ---------------------- Communication & marketing ------------------- */

type Folder = "family" | "staff" | "enquiries" | "business";

function CommsScreen() {
  const [mode, setMode] = useState<"email" | "planner">("email");
  const [folder, setFolder] = useState<Folder>("enquiries");
  const [reply, setReply] = useState("");
  const [tried, setTried] = useState(false);
  const [planner, setPlanner] = useState(PLANNER);

  const cycle = (i: number) =>
    setPlanner((p) => p.map((x, j) => (j === i ? { ...x, status: x.status === "Idea" ? "Draft" : x.status === "Draft" ? "Ready" : "Idea" } : x)));

  return (
    <div>
      <Segmented
        label="Communication view"
        value={mode}
        onChange={setMode}
        options={[
          { id: "email", label: "Email" },
          { id: "planner", label: "Marketing planner" },
        ]}
      />

      {mode === "email" ? (
        <div className="mt-4 grid gap-3 md:grid-cols-[11rem_minmax(0,1fr)]">
          <nav aria-label="Mailboxes" className="flex gap-1.5 overflow-x-auto md:flex-col">
            {(
              [
                ["family", "Family email"],
                ["staff", "Staff email"],
                ["enquiries", "Enquiries"],
                ["business", "Business inbox"],
              ] as [Folder, string][]
            ).map(([id, l]) => (
              <button
                key={id}
                type="button"
                aria-pressed={folder === id}
                onClick={() => setFolder(id)}
                className={cn("flex min-h-[40px] shrink-0 items-center justify-between gap-2 rounded-lg px-3 text-left text-sm", focusRing, folder === id ? "bg-lilac-100 font-medium text-charcoal" : "text-charcoal/75 hover:bg-white")}
              >
                {l}
                {id === "enquiries" && <span className="rounded-full bg-charcoal px-1.5 text-[0.65rem] font-semibold text-white">1</span>}
              </button>
            ))}
          </nav>

          <div className="min-w-0" data-folder={folder}>
            {folder === "enquiries" && (
              <Panel title={ENQUIRY.subject} aside={<Tag tone="lilac">New enquiry</Tag>}>
                <div className="px-4 py-3 text-sm">
                  <p className="text-charcoal/65">
                    {ENQUIRY.from} · {ENQUIRY.received}
                  </p>
                  <p className="mt-2 text-charcoal">{ENQUIRY.body}</p>
                </div>
                <div className="border-t border-charcoal/10 px-4 py-3">
                  <p className="text-sm font-medium text-charcoal">Reply with a template</p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {TEMPLATES.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => {
                          setReply(t.body);
                          setTried(false);
                        }}
                        className={cn("min-h-[40px] rounded-lg border border-charcoal/15 bg-white px-3 text-sm text-charcoal hover:bg-lilac-50", focusRing)}
                        data-template={t.id}
                      >
                        {t.name}
                      </button>
                    ))}
                  </div>
                  <label htmlFor="tour-reply" className="sr-only">
                    Reply
                  </label>
                  <textarea
                    id="tour-reply"
                    rows={6}
                    value={reply}
                    onChange={(e) => setReply(e.target.value)}
                    placeholder="Choose a template, then edit it before sending."
                    className="input mt-3 text-sm"
                  />
                  <div className="mt-2 flex flex-wrap items-center gap-3">
                    <button type="button" disabled={!reply.trim()} onClick={() => setTried(true)} className="btn-primary min-h-[44px]">
                      Send reply
                    </button>
                    {tried && (
                      <span role="status" className="text-sm text-charcoal/75">
                        This is a sample, so nothing was sent.
                      </span>
                    )}
                  </div>
                </div>
              </Panel>
            )}
            {folder !== "enquiries" && (
              <Panel title={{ family: "Family email", staff: "Staff email", business: "Business inbox" }[folder]}>
                <ul className="divide-y divide-charcoal/10 text-sm">
                  {{
                    family: [
                      ["To Kererū whānau", "Library walk on Thursday", "Sent Mon"],
                      ["To all families", "Autumn open morning", "Draft"],
                      ["To Thompson whānau", "Statement for March", "Ready to review"],
                    ],
                    staff: [
                      ["To all staff", "Team meeting moved to Wednesday", "Sent Tue"],
                      ["To Tūī team", "Cover for Thursday", "Sent today"],
                    ],
                    business: [
                      ["From Sample Supplies", "Your order has been dispatched", "Today"],
                      ["From Ministry of Education", "Funding information update", "Yesterday"],
                      ["From the accountant", "End of month", "Mon"],
                    ],
                  }[folder].map(([a, b, c]) => (
                    <li key={b} className="flex flex-wrap items-center gap-2 px-4 py-2.5">
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium text-charcoal">{b}</span>
                        <span className="block text-charcoal/65">{a}</span>
                      </span>
                      <Tag>{c}</Tag>
                    </li>
                  ))}
                </ul>
                {folder === "business" && <p className="border-t border-charcoal/10 px-4 py-3 text-sm text-charcoal/75">Kept separate from family and staff email.</p>}
              </Panel>
            )}
          </div>
        </div>
      ) : (
        <div className="mt-4 space-y-3" data-planner>
          <p className="text-sm text-charcoal/75">Tap a post to move it from idea to draft to ready.</p>
          <div className="grid gap-2 sm:grid-cols-4">
            {planner.map((p, i) => (
              <button
                key={p.title}
                type="button"
                onClick={() => cycle(i)}
                className={cn("min-h-[96px] rounded-xl border border-charcoal/10 bg-white p-3 text-left hover:border-charcoal/25", focusRing)}
                data-post={p.title}
              >
                <span className="block text-xs font-medium text-charcoal/60">{p.day}</span>
                <span className="mt-1 block text-sm font-medium text-charcoal">{p.title}</span>
                <span className="mt-2 block">
                  <Pill tone={p.status === "Ready" ? "ready" : p.status === "Draft" ? "attention" : "lilac"}>{p.status}</Pill>
                </span>
              </button>
            ))}
          </div>
          <Panel title="Ideas">
            <ul className="divide-y divide-charcoal/10 text-sm">
              {["Rainy-day play ideas for whānau", "Kaiako spotlight: why Aroha loves the babies' room", "What to pack for your first week"].map((x) => (
                <li key={x} className="px-4 py-2.5 text-charcoal">
                  {x}
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      )}
    </div>
  );
}
