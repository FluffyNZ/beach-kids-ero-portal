// Basic / Standard / Pro for the public homepage. Display only: there is
// no checkout, subscription or feature restriction behind these plans, and
// the learning features in development aren't assigned to any of them.

import { cn } from "@/lib/utils";

type PlanId = "basic" | "standard" | "pro";

export const PLANS: { id: PlanId; name: string; tagline: string; price: number; recommended?: boolean; lead?: string; points: string[] }[] = [
  {
    id: "basic",
    name: "Basic",
    tagline: "Run the day",
    price: 99,
    points: ["Children, staff and whānau records", "Bookings, attendance and the weekly roster", "Calendar, tasks and family email", "Sunblock charts and core safety registers"],
  },
  {
    id: "standard",
    name: "Standard",
    tagline: "Manage the centre",
    price: 169,
    recommended: true,
    lead: "Everything in Basic, plus",
    points: ["Leave, cover and room ratios", "Fees, family accounts, invoices and statements", "Policies, ERO checklist and Evidence Library", "Stocktakes, suppliers and enquiry follow-up"],
  },
  {
    id: "pro",
    name: "Pro",
    tagline: "Oversee the business",
    price: 249,
    lead: "Everything in Standard, plus",
    points: ["Income, funding and outgoings oversight", "Xero payment matching you approve", "Shared business inbox and marketing planner", "Printable Audit Pack"],
  },
];

const B = ["basic", "standard", "pro"] as const;
const S = ["standard", "pro"] as const;
const P = ["pro"] as const;

export const COMPARISON: { group: string; rows: [string, readonly PlanId[]][] }[] = [
  {
    group: "Children and whānau",
    rows: [
      ["Child and staff profiles", B],
      ["Contacts and permissions", B],
      ["Health and allergies", B],
      ["Bookings and attendance", B],
      ["Sunblock charts", B],
    ],
  },
  {
    group: "Staff and rostering",
    rows: [
      ["Weekly roster", B],
      ["Leave and coverage", S],
      ["Room ratios", S],
      ["Roster history", S],
      ["Qualification reviews", S],
    ],
  },
  {
    group: "Fees and finance",
    rows: [
      ["Fees and family accounts", S],
      ["Invoices and statements", S],
      ["Income, funding and outgoings oversight", P],
      ["Xero payment matching, approved by a person", P],
    ],
  },
  {
    group: "Operations, safety and compliance",
    rows: [
      ["Calendar and tasks", B],
      ["Core safety registers", B],
      ["Stocktakes and suppliers", S],
      ["Policy reviews", S],
      ["ERO checklist", S],
      ["Evidence Library", S],
      ["Printable Audit Pack", P],
    ],
  },
  {
    group: "Communication and marketing",
    rows: [
      ["Family email", B],
      ["Enquiry follow-up", S],
      ["Shared business inbox", P],
      ["Marketing planner", P],
    ],
  },
];

function Tick({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" className={cn("h-4 w-4 shrink-0 text-lilac-600", className)} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 10.5l4 4 8-9" />
    </svg>
  );
}

export function Pricing() {
  return (
    <div>
      <div className="grid gap-4 lg:grid-cols-3 lg:items-stretch" data-plans>
        {PLANS.map((p) => (
          <div
            key={p.id}
            data-plan={p.id}
            className={cn(
              "relative flex flex-col rounded-2xl border bg-white p-6",
              p.recommended ? "border-charcoal shadow-[0_18px_40px_rgba(41,39,53,0.12)] lg:-my-3 lg:py-9" : "border-charcoal/10"
            )}
          >
            {p.recommended && (
              <span className="absolute -top-3 left-6 rounded-full bg-charcoal px-3 py-1 text-xs font-semibold text-white">Recommended for centre managers</span>
            )}
            <p className="text-lg font-semibold text-charcoal">
              {p.name} <span className="font-normal text-charcoal/60">· {p.tagline}</span>
            </p>
            <p className="mt-4 flex flex-wrap items-baseline gap-x-2">
              <span className="text-5xl font-bold tracking-[-0.03em] text-charcoal" data-price>
                ${p.price}
              </span>
              <span className="text-sm text-charcoal/70">+ GST per centre, per month</span>
            </p>
            {p.lead && <p className="mt-5 text-sm font-medium text-charcoal">{p.lead}:</p>}
            <ul className={cn("space-y-2 text-sm text-charcoal/85", p.lead ? "mt-2" : "mt-5")}>
              {p.points.map((x) => (
                <li key={x} className="flex gap-2.5">
                  <Tick className="mt-0.5" />
                  {x}
                </li>
              ))}
            </ul>
            <div className="mt-auto pt-7">
              <a href="#demo" className={cn("min-h-[48px] w-full text-base", p.recommended ? "btn-primary" : "btn-secondary")}>
                Book a demo
              </a>
            </div>
          </div>
        ))}
      </div>

      <p className="mt-6 text-center text-sm text-charcoal/75">
        Prices are in NZD + GST, per physical centre per month, and include every room and staff member at that centre. Staff still see only what their role allows.
      </p>

      <details className="group mt-8 overflow-hidden rounded-2xl border border-charcoal/10 bg-white" data-compare>
        <summary className="flex min-h-[56px] cursor-pointer list-none items-center justify-between gap-3 px-5 text-base font-semibold text-charcoal hover:bg-lilac-50/60 [&::-webkit-details-marker]:hidden">
          Compare everything in each plan
          <svg viewBox="0 0 20 20" aria-hidden="true" className="h-5 w-5 shrink-0 transition-transform group-open:rotate-180" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M5 8l5 5 5-5" />
          </svg>
        </summary>
        <div className="border-t border-charcoal/10">
          <table className="w-full table-fixed text-left text-sm">
            <caption className="sr-only">What each plan includes</caption>
            <thead className="sticky top-16 z-10 bg-white">
              <tr className="border-b border-charcoal/10">
                <th scope="col" className="w-[46%] px-4 py-3 font-medium text-charcoal/65 sm:w-1/2 sm:px-5">
                  Feature
                </th>
                {PLANS.map((p) => (
                  <th key={p.id} scope="col" className="px-1 py-3 text-center font-semibold text-charcoal">
                    {p.name}
                  </th>
                ))}
              </tr>
            </thead>
            {COMPARISON.map((g) => (
              <tbody key={g.group} className="border-b border-charcoal/10 last:border-b-0">
                <tr className="bg-canvas">
                  <th colSpan={4} scope="colgroup" className="px-4 py-2 text-xs font-semibold text-charcoal sm:px-5">
                    {g.group}
                  </th>
                </tr>
                {g.rows.map(([label, plans]) => (
                  <tr key={label} className="border-t border-charcoal/5">
                    <th scope="row" className="px-4 py-2.5 font-normal text-charcoal/85 sm:px-5">
                      {label}
                    </th>
                    {PLANS.map((p) => (
                      <td key={p.id} className="px-1 py-2.5 text-center">
                        {plans.includes(p.id) ? (
                          <>
                            <Tick className="mx-auto" />
                            <span className="sr-only">Included</span>
                          </>
                        ) : (
                          <span className="text-charcoal/30" aria-label="Not included">
                            –
                          </span>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
          <p className="border-t border-charcoal/10 bg-lilac-50 px-5 py-3 text-sm text-charcoal/80">
            Learning stories, planning and curriculum, the whānau newsfeed, the photo library and PGC are in development. They don&apos;t have a launch date and aren&apos;t part of a plan yet.
          </p>
        </div>
      </details>
    </div>
  );
}
