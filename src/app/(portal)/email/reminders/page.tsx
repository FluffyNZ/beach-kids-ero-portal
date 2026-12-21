import Link from "next/link";
import { EmailPage } from "@/components/email/email-page";
import { StatusPill } from "@/components/ui/status-pill";
import { getEmailOverview } from "@/lib/data/email-hub";
import { familyReminderHref } from "@/lib/email-reminders";
import { fmtDate } from "@/lib/finance-format";
import { formatNzDateTime } from "@/lib/nz-time";

export const metadata = { title: "Email reminders" };
export const dynamic = "force-dynamic";

const KIND_LABEL = { birthday: "Birthday", welcome: "Starting", farewell: "Leaving" } as const;

// Email tools → Reminders: birthdays, first days and last days in the next
// 7 days (what the Email reminder count counts). Never part of unread.
export default async function RemindersPage() {
  const o = await getEmailOverview();
  return (
    <EmailPage title="Reminders" description="Birthdays, first days and last days in the next 7 days.">
      <div className="card overflow-hidden" data-reminders>
        {o.reminders.length === 0 ? (
          <p className="px-5 py-6 text-sm text-charcoal/70">Nothing coming up this week.</p>
        ) : (
          <ul className="divide-y divide-charcoal/10">
            {o.reminders.map((r) => {
              const href = familyReminderHref(r);
              return (
                <li key={`${r.kind}-${r.childId}-${r.date}`} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                  <span className="min-w-0 text-sm">
                    <span className="font-medium text-charcoal">
                      {r.childName}
                      {r.kind === "birthday" && r.turningAge !== null ? ` turns ${r.turningAge}` : ""}
                    </span>
                    <span className="block text-xs text-charcoal/70">
                      {KIND_LABEL[r.kind]} · {r.isToday ? "today" : fmtDate(r.date)}
                      {r.roomName ? ` · ${r.roomName}` : ""}
                    </span>
                  </span>
                  {r.alreadyHandled === "sent" ? (
                    <StatusPill tone="ready">Email sent</StatusPill>
                  ) : r.alreadyHandled === "scheduled" ? (
                    <span className="flex flex-wrap items-center gap-2" data-reminder-scheduled>
                      <StatusPill tone="ready">Scheduled{r.scheduledFor ? ` · ${formatNzDateTime(r.scheduledFor)}` : ""}</StatusPill>
                      <Link href={href} className="text-sm font-medium text-lilac-700 underline-offset-4 hover:underline">
                        Open
                      </Link>
                    </span>
                  ) : (
                    <Link href={href} className="btn-secondary min-h-[44px] px-3 py-1.5 md:min-h-0">
                      {r.alreadyHandled === "draft" ? "Continue draft" : `Write ${KIND_LABEL[r.kind].toLowerCase()} email`}
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </EmailPage>
  );
}
