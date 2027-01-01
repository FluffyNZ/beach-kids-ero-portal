"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { NAV_GROUPS, NAV_BOTTOM_ITEMS, activeNavIndex, type ShellNavItem } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { signOut } from "@/lib/actions/auth";
import { Avatar } from "@/components/ui/avatar";
import { Logo } from "@/components/brand/logo";
import { IconButton } from "@/components/ui/icon-button";
import { inboxBadge, useInboxStatus } from "@/components/inbox/inbox-live";
import {
  HomeIcon,
  ChecklistIcon,
  PolicyIcon,
  StaffIcon,
  RoomsIcon,
  AttendanceIcon,
  ChildrenIcon,
  ActionsIcon,
  SettingsIcon,
  StockIcon,
  FinancesIcon,
  ShieldCheckIcon,
  BookOpenIcon,
  CalendarIcon,
  MailIcon,
  MegaphoneIcon,
  RecordsFolderIcon,
  ReportsIcon,
  HelpIcon,
  ChevronDownIcon,
  LogoutIcon,
  InboxIcon,
  CreditCardIcon,
  PhotosIcon,
  TargetIcon,
} from "@/components/icons";

const ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  home: HomeIcon,
  children: ChildrenIcon,
  staff: StaffIcon,
  rooms: RoomsIcon,
  attendance: AttendanceIcon,
  evaluation: TargetIcon,
  learning: BookOpenIcon,
  email: MailIcon,
  inbox: InboxIcon,
  photos: PhotosIcon,
  marketing: MegaphoneIcon,
  calendar: CalendarIcon,
  actions: ActionsIcon,
  recordsFolder: RecordsFolderIcon,
  fees: CreditCardIcon,
  finances: FinancesIcon,
  stock: StockIcon,
  checklist: ChecklistIcon,
  policies: PolicyIcon,
  records: ShieldCheckIcon,
  reports: ReportsIcon,
  help: HelpIcon,
  settings: SettingsIcon,
};

function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(href + "/");
}

function NavRow({
  item,
  pathname,
  isCurrent,
  badgeCounts,
}: {
  item: ShellNavItem;
  pathname: string;
  /** Whether this item is the one the current route belongs to (see activeNavIndex). */
  isCurrent: boolean;
  badgeCounts?: Record<string, number>;
}) {
  const inbox = useInboxStatus();
  // Email: the live unread count (inbox logins), never reminders added to it.
  // Logins without inbox access see this week's reminders instead, in grey.
  const emailItem = item.badgeKey === "email";
  const liveBadge = item.badgeKey === "inboxUnread" || (emailItem && inbox) ? inboxBadge(inbox) : null;
  const reminderCount = emailItem && !inbox ? badgeCounts?.emailReminders ?? 0 : 0;
  const badgeCount = item.badgeKey && item.badgeKey !== "inboxUnread" && !emailItem ? badgeCounts?.[item.badgeKey] ?? 0 : 0;
  const Icon = ICONS[item.icon];
  const hasChildren = Boolean(item.children?.length);
  const childActive = item.children?.some((c) => isActive(pathname, c.href)) ?? false;
  const active = isCurrent;
  const [open, setOpen] = useState(childActive);

  if (item.status === "soon") {
    return (
      <div
        className="flex cursor-default items-center gap-3 rounded-lg px-3 py-[7px] text-sm font-medium text-charcoal/30"
        title="Coming soon — not built yet"
      >
        <Icon className="h-[18px] w-[18px] shrink-0" />
        <span className="truncate">{item.label}</span>
        <span className="badge ml-auto bg-charcoal/5 px-2 py-0.5 text-[10px] text-charcoal/40">Soon</span>
      </div>
    );
  }

  return (
    <div>
      {/* Phase 3 (Contra visual refit): a subtle, rectangular pale-lilac
          active state — replaces the previous fully-rounded burgundy pill.
          Colour/weight live on this wrapper; the Link and toggle button
          inherit them (Tailwind's preflight sets `a { color: inherit }`),
          so this is the only place "active" styling is decided. */}
      <div
        className={cn(
          "group flex items-center rounded-lg transition-colors",
          active ? "bg-lilac-100 font-semibold text-charcoal" : "font-medium text-charcoal/60 hover:bg-charcoal/5 hover:text-charcoal"
        )}
      >
        <Link
          href={item.href!}
          aria-current={active ? "page" : undefined}
          className="flex flex-1 items-center gap-3 px-3 py-[7px] text-sm"
        >
          <Icon className="h-[18px] w-[18px] shrink-0" />
          <span className="truncate">{item.label}</span>
          {badgeCount > 0 && (
            <span className="ml-auto flex h-5 min-w-[20px] items-center justify-center rounded-full bg-status-action px-1.5 text-[11px] font-semibold text-white">
              {badgeCount > 99 ? "99+" : badgeCount}
            </span>
          )}
          {reminderCount > 0 && (
            <span
              className="ml-auto flex h-5 min-w-[20px] items-center justify-center rounded-full bg-charcoal/[0.08] px-1.5 text-[11px] font-semibold text-charcoal/80"
              title={`${reminderCount} email ${reminderCount === 1 ? "reminder" : "reminders"} this week`}
              data-email-reminders-badge
            >
              <span aria-hidden="true">{reminderCount > 99 ? "99+" : reminderCount}</span>
              <span className="sr-only">{`${reminderCount} email ${reminderCount === 1 ? "reminder" : "reminders"} this week`}</span>
            </span>
          )}
          {liveBadge && (
            <span
              data-inbox-badge={liveBadge.tone}
              title={liveBadge.label}
              className={cn(
                "ml-auto flex h-5 min-w-[20px] items-center justify-center rounded-full px-1.5 text-[11px] font-semibold",
                liveBadge.tone === "warning" ? "bg-status-attentionBg text-status-attention ring-1 ring-status-attention/40" : "bg-status-action text-white"
              )}
            >
              <span aria-hidden="true">{liveBadge.text}</span>
              <span className="sr-only">{liveBadge.label}</span>
            </span>
          )}
        </Link>
        {hasChildren && (
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-label={open ? `Collapse ${item.label}` : `Expand ${item.label}`}
            className="mr-1.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full hover:bg-charcoal/10"
          >
            <ChevronDownIcon className={cn("h-3.5 w-3.5 transition-transform", open ? "rotate-180" : "")} />
          </button>
        )}
      </div>

      {hasChildren && open && (
        <div className="ml-[26px] mt-0.5 flex flex-col gap-0.5 border-l border-charcoal/10 pl-3">
          {item.children!.map((child) => {
            const childIsActive = isActive(pathname, child.href);
            return (
              <Link
                key={child.href}
                href={child.href}
                className={cn(
                  "rounded-lg px-3 py-1.5 text-sm transition-colors",
                  childIsActive
                    ? "bg-lilac-100 font-medium text-charcoal"
                    : "text-charcoal/55 hover:bg-charcoal/5 hover:text-charcoal"
                )}
              >
                {child.label}
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function Sidebar({
  userName,
  userEmail,
  badgeCounts,
  inboxAllowed = false,
  photosAllowed = false,
}: {
  userName: string;
  userEmail?: string | null;
  badgeCounts?: Record<string, number>;
  /** Business Inbox is listed only for logins with inbox access. */
  inboxAllowed?: boolean;
  /** Photos is listed only for logins that can see the photo gallery (admin, for now). */
  photosAllowed?: boolean;
}) {
  const pathname = usePathname();
  const visible = (item: ShellNavItem) => (item.requires === "inbox" ? inboxAllowed : item.requires === "photos" ? photosAllowed : true);
  const groups = NAV_GROUPS.map((g) => ({ ...g, items: g.items.filter(visible) }));
  // Exactly one item is highlighted: the most specific match for this route.
  const allItems = [...groups.flatMap((g) => g.items), ...NAV_BOTTOM_ITEMS];
  const currentItem = allItems[activeNavIndex(pathname, allItems)];

  // The menu stays in place while the page scrolls. If it is taller than the
  // screen, the list in the middle scrolls on its own and the account row stays visible.
  return (
    <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col self-start border-r border-charcoal/10 bg-white md:flex print:hidden">
      {/* Earlydesk product logo (links Home), with the centre it's running
          for underneath. Beach Kids is the centre's own name, so it stays —
          Earlydesk is the product, Beach Kids is the centre. */}
      <div className="px-3 pb-1.5 pt-4">
        <Link
          href="/dashboard"
          aria-label="Earlydesk — go to Home"
          className="block rounded-xl px-2 py-1.5 transition-colors hover:bg-charcoal/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/40"
        >
          <Logo variant="full" height={26} decorative />
        </Link>
        <div className="mt-2.5 flex items-center gap-2 rounded-xl border border-charcoal/10 bg-canvas px-3 py-2">
          <span className="h-2 w-2 shrink-0 rounded-full bg-lilac-400" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold leading-tight text-charcoal">Beach Kids</span>
            <span className="block truncate text-xs leading-tight text-charcoal/70">Waihi centre</span>
          </span>
        </div>
      </div>

      <nav className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-3 pb-2 pt-1">
        {groups.map((group) => (
          <div key={group.label} className="flex flex-col gap-0.5">
            <p className="px-3 pb-1 pt-0.5 text-[10px] font-medium uppercase tracking-wider text-charcoal/30">
              {group.label}
            </p>
            {group.items.map((item) => (
              <NavRow key={item.label} item={item} pathname={pathname} isCurrent={item === currentItem} badgeCounts={badgeCounts} />
            ))}
          </div>
        ))}
      </nav>

      <div className="flex flex-col gap-0.5 border-t border-charcoal/10 px-3 py-2.5">
        {NAV_BOTTOM_ITEMS.map((item) => (
          <NavRow key={item.label} item={item} pathname={pathname} isCurrent={item === currentItem} badgeCounts={badgeCounts} />
        ))}
      </div>

      <div className="flex items-center gap-2.5 border-t border-charcoal/10 px-3 py-2.5">
        <Avatar name={userName} size="md" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-charcoal">{userName}</p>
          {userEmail && <p className="truncate text-xs text-charcoal/45">{userEmail}</p>}
        </div>
        <form action={signOut}>
          <IconButton label="Sign out" size="sm" type="submit">
            <LogoutIcon className="h-4 w-4" />
          </IconButton>
        </form>
      </div>
    </aside>
  );
}
