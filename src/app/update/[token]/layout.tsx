import type { Metadata } from "next";
import { LinkProvider } from "@/components/staff-update/su-context";

// A staff member's own page, opened from the private link in their email.
// Nobody is signed in and no menus are shown. Every read and action checks
// the link again. The address is never passed on to another site, and the
// title never says which policy: this is often a shared device.
export const metadata: Metadata = { title: "Staff update", robots: { index: false, follow: false }, referrer: "no-referrer" };
export const dynamic = "force-dynamic";

export default function UpdateLayout({ children, params }: { children: React.ReactNode; params: { token: string } }) {
  return (
    <LinkProvider token={params.token}>
      <div className="min-h-screen bg-neutral-50"><main className="mx-auto w-full max-w-3xl px-4 pb-16 pt-4 md:px-8" data-link-page>{children}</main></div>
    </LinkProvider>
  );
}
