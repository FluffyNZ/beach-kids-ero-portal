import Link from "next/link";
import { signOut } from "@/lib/actions/auth";
import { Logo } from "@/components/brand/logo";
import { LogoutIcon } from "@/components/icons";
import { getCurrentProfile } from "@/lib/data/profiles";

export const dynamic = "force-dynamic";

// The family app's own small shell (whānau access, stage B). None of the
// staff menus, so a family login is never shown a link it can't use.
export default async function WhanauLayout({ children }: { children: React.ReactNode }) {
  const me = await getCurrentProfile().catch(() => null);
  return (
    <div className="flex min-h-screen flex-col bg-neutral-50">
      <header className="sticky top-0 z-10 border-b border-charcoal/10 bg-white/95 backdrop-blur">
        <div className="mx-auto flex w-full max-w-2xl items-center justify-between gap-3 px-4 py-3">
          <Link href="/whanau" aria-label="Beach Kids family app" className="shrink-0 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/40">
            <Logo variant="full" height={22} decorative />
          </Link>
          {me && (
            <form action={signOut}>
              <button type="submit" className="btn-ghost" aria-label="Sign out" title="Sign out" data-family-signout>
                <LogoutIcon className="h-5 w-5" />
                <span className="hidden sm:inline">Sign out</span>
              </button>
            </form>
          )}
        </div>
      </header>
      <main className="mx-auto w-full max-w-2xl flex-1 px-4 pb-16 pt-6">{children}</main>
    </div>
  );
}
