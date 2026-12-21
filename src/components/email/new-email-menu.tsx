"use client";

import { LinkMenu, type MenuLink } from "@/components/staff/directory/menu";

export type NewEmailChoice = MenuLink;

const CENTRE: NewEmailChoice[] = [
  { key: "quick", href: "/email/compose", label: "Quick email", hint: "From Earlydesk · plain text, one private copy each" },
  { key: "design", href: "/email/design", label: "Design email", hint: "From Earlydesk · logo, photos and sections" },
  { key: "welcome", href: "/children/welcome", label: "Family welcome", hint: "Personalised for each adult, from family records" },
  { key: "template", href: "/email/templates", label: "Use a template", hint: "Start from a saved email or design" },
];

/** "New email": only what this login can use. In Inbox, the business
 * mailbox comes first. */
export function NewEmailMenu({ business = null, businessFirst = false }: { business?: { address: string } | null; businessFirst?: boolean }) {
  const biz: NewEmailChoice[] = business ? [{ key: "business", href: "/email/inbox/compose", label: "Business email", hint: `From the Business Inbox · ${business.address}` }] : [];
  const items = businessFirst ? [...biz, ...CENTRE] : [...CENTRE, ...biz];
  return (
    <LinkMenu
      title="New email"
      items={items}
      wide
      trigger={<>New email ▾</>}
      buttonLabel="New email"
      buttonClassName="btn-primary min-h-[44px] md:min-h-0"
      dataAttr={{ "data-new-email": "" }}
    />
  );
}
