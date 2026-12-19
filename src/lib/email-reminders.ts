import { EMAIL_REMINDER_TEMPLATE_KEY } from "@/lib/constants";
import { welcomeEntryForChild } from "@/lib/onboarding/new-families";
import type { UpcomingFamilyReminder } from "@/lib/types";

/** Where a family reminder's button goes. Birthdays and last days open the
 * composer (or their saved draft). A first day opens the personalised
 * welcome email for that child's family: its draft if there is one,
 * otherwise the preparation screen. Never the general composer, which would
 * fill the welcome with sample details. */
export function familyReminderHref(r: UpcomingFamilyReminder): string {
  if (r.kind === "welcome") return r.welcome ? `/children/welcome?email=${r.welcome.id}` : `/children/welcome?child=${r.childId}`;
  return (r.alreadyHandled === "draft" || r.alreadyHandled === "scheduled") && r.draftEmailId
    ? `/email/compose?draftId=${r.draftEmailId}`
    : `/email/compose?template=${EMAIL_REMINDER_TEMPLATE_KEY[r.kind]}&childId=${r.childId}&reminderKind=${r.kind}&reminderDate=${r.date}`;
}

/** The button for a first day, or null when the welcome has been sent. */
export function welcomeReminderAction(r: UpcomingFamilyReminder): { label: string; href: string } | null {
  if (r.alreadyHandled === "sent") return null;
  return welcomeEntryForChild(r.childId, r.welcome ?? null);
}
