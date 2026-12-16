import { redirect } from "next/navigation";
import { getPhotoAccess } from "@/lib/data/photo-access";
import { anyPhotoAccess, NO_PHOTO_ACCESS } from "@/lib/photos/access";
import { Sidebar } from "@/components/sidebar";
import { Topbar } from "@/components/topbar";
import { MobileNav } from "@/components/mobile-nav";
import { getCurrentProfile } from "@/lib/data/profiles";
import { countOutstandingReminders } from "@/lib/data/email";
import { getInboxStatus } from "@/lib/data/inbox";
import { InboxLiveProvider } from "@/components/inbox/inbox-live";
import { KAIAKO_HOME, isManagementRole } from "@/lib/access";

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  // This layout wraps every page in the app, so a failure here must never
  // take the whole site down. countOutstandingReminders() depends on the
  // 0050 migration (email_messages, children.start_date/leaving_date) —
  // if the code ever ships to Vercel slightly before that migration is run
  // in Supabase, this would otherwise 500 every single page. Caught and
  // defaulted to 0 (badge just doesn't show yet) instead.
  const profileP = getCurrentProfile();
  const [profile, emailReminderCount, inboxStatus] = await Promise.all([
    profileP,
    countOutstandingReminders().catch(() => 0),
    // Business Inbox: null for anyone without inbox access, so they get no
    // sidebar item, badge or Home card, and their browser never asks for it.
    // Only the saved numbers are read here (no call to Gmail), so pages never
    // wait on Google; the browser asks for fresh numbers once it's loaded.
    // Started as soon as the profile is known, alongside the reminders.
    profileP.then((p) => getInboxStatus({ profile: p })).catch(() => null),
  ]);
  // These are the management pages. A kaiako login is normally sent to its
  // own pages by the sign-in gate before it gets here; this is the second
  // check, so the management menus are never drawn for one.
  if (profile && !isManagementRole(profile.role)) redirect(KAIAKO_HOME);
  const userName = profile?.full_name ?? "Manager";
  // Photos (0123): admin logins only, for now.
  // Photos: admins, and logins given photo access (0125).
  const photosAllowed = anyPhotoAccess(await getPhotoAccess().catch(() => NO_PHOTO_ACCESS));

  return (
    <InboxLiveProvider initial={inboxStatus}>
      <div className="flex min-h-screen">
        <Sidebar
          userName={userName}
          userEmail={profile?.email}
          badgeCounts={{ emailReminders: emailReminderCount }}
          inboxAllowed={inboxStatus !== null}
          photosAllowed={photosAllowed}
        />
        {/* min-w-0 lets this column shrink to the screen: without it, a wide
            table (Roster, Attendance, the booked roll) stretched the whole
            page past the phone's width and the edges were cut off, instead of
            the table scrolling inside its own card. */}
        <div className="flex min-h-screen min-w-0 flex-1 flex-col">
          <Topbar userName={userName} />
          <main className="min-w-0 flex-1 px-4 pb-20 pt-6 md:px-8 md:pb-10 print:p-0">{children}</main>
        </div>
        <MobileNav inboxAllowed={inboxStatus !== null} photosAllowed={photosAllowed} />
      </div>
    </InboxLiveProvider>
  );
}
