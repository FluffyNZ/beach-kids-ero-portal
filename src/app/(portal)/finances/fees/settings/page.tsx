import Link from "next/link";
import { FinancePage } from "@/components/finances/finance-page";
import { getFeeSettingsFrom } from "@/lib/data/fee-agreements";
import { createClient } from "@/lib/supabase/server";
import { formatCurrency } from "@/lib/utils";

export const metadata = { title: "Fee settings" };
export const dynamic = "force-dynamic";

const link = "font-medium text-lilac-700 underline-offset-4 hover:underline";

/** Fee settings (p210): one page that says where each fee setting lives. Nothing is edited here: each setting keeps its one home, and this page points to it. */
export default async function FeeSettingsPage() {
  const settings = await getFeeSettingsFrom(createClient());
  const pct = Math.round(settings.sibling_discount_percent * 1000) / 10;
  const homes: Array<{ key: string; title: string; where: string; items: string[]; href: string; action: string; note?: string }> = [
    {
      key: "centre",
      title: "Centre defaults",
      where: "Settings → Fees & billing",
      items: [`Standard hourly rate: ${formatCurrency(settings.standard_hourly_rate)}`, `Sibling discount: ${pct}%`, `20 Hours ECE: up to ${settings.ece_daily_max_hours} hours a day, ${settings.ece_weekly_max_hours} a week`, "Invoice due dates, bank details and card payments", "Automatic posting and overdue reminders (switched on per family)"],
      href: "/settings#fees",
      action: "Open centre defaults",
      note: "Apply to every child unless their own agreement says otherwise.",
    },
    {
      key: "child",
      title: "A child's fee agreement",
      where: "Children → the child → Fees",
      items: ["Hourly or fixed weekly fee, and their own rate", "Agreed discounts", "Signed 20 Hours ECE hours, day by day", "WINZ subsidy on file", "Booked sessions (under Bookings)"],
      href: "/children",
      action: "Find a child",
      note: "Dated: a change applies from the week you choose and never rewrites earlier weeks.",
    },
    {
      key: "family",
      title: "A family account",
      where: "Family accounts → the family → Billing settings",
      items: ["Who pays, and where invoices are emailed", "Invoice emails on or off", "How they pay and when a payment is expected", "Statements and overdue reminders", "Posting their weekly charge automatically"],
      href: "/finances/clients",
      action: "Open family accounts",
    },
    {
      key: "week",
      title: "One week only",
      where: "Weekly fees → Week options",
      items: ["No fees this week for chosen children", "Pause weekly fees for everyone", "Clear unsent drafts", "Planned absences, charged or not (on Attendance)"],
      href: "/finances/fees",
      action: "Open weekly fees",
      note: "A change for one week never overwrites a booking, an agreement or an attendance record.",
    },
    {
      key: "invoices",
      title: "Invoices and payments",
      where: "Invoices and Payments",
      items: ["Approve, schedule, issue and email invoices", "Match bank payments to families (admin only)", "Family credit and unallocated money", "Xero stays read-only unless you approve a match"],
      href: "/finances/invoices",
      action: "Open invoices",
    },
    {
      key: "setup",
      title: "Set-up",
      where: "More → Starting balances",
      items: ["Balances carried over from before Earlydesk", "The weeks billed as copies for the move"],
      href: "/finances/transition",
      action: "Open starting balances",
      note: "Done once. You shouldn't need this week to week.",
    },
  ];
  return (
    <FinancePage title="Fee settings" description="Each fee setting has one home. This page shows where, and what the centre defaults are now.">
      <ul className="grid gap-4 md:grid-cols-2" data-fee-settings>
        {homes.map((h) => (
          <li key={h.key} className="flex flex-col rounded-2xl border border-charcoal/10 bg-white px-5 py-4" data-setting-home={h.key}>
            <h2 className="text-base font-semibold text-charcoal">{h.title}</h2>
            <p className="text-xs font-medium text-charcoal/70">{h.where}</p>
            <ul className="mt-2 flex-1 list-disc space-y-0.5 pl-5 text-sm text-charcoal">
              {h.items.map((i) => (
                <li key={i}>{i}</li>
              ))}
            </ul>
            {h.note && <p className="mt-2 text-xs text-charcoal/70">{h.note}</p>}
            <p className="mt-3 text-sm">
              <Link href={h.href} className={link}>
                {h.action}
              </Link>
            </p>
          </li>
        ))}
      </ul>
    </FinancePage>
  );
}
