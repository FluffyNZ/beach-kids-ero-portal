import Link from "next/link";
import { redirect } from "next/navigation";
import { signOut } from "@/lib/actions/auth";
import { Logo } from "@/components/brand/logo";
import { LogoutIcon } from "@/components/icons";
import { MyNav } from "@/components/my/my-nav";
import { getMyContext } from "@/lib/data/my";
import { ROLE_LABEL } from "@/lib/access";
import { initials } from "@/lib/utils";
import { getPhotoAccess } from "@/lib/data/photo-access";
import { anyPhotoAccess } from "@/lib/photos/access";

export const dynamic = "force-dynamic";

// The kaiako pages: today's children, the published roster, and their own
// leave. Deliberately its own small shell — none of the management menus —
// so a kaiako login is never shown a link it can't use. A management login
// can open these pages too, to see exactly what kaiako see.
export default async function MyLayout({ children }: { children: React.ReactNode }) {
  const me = await getMyContext();
  if (!me) redirect("/login");
  const isManagement = me.role !== "kaiako";
  // Moments (Photos stage 3): shown to logins given photo access.
  const moments = me.state === "ok" && anyPhotoAccess(await getPhotoAccess().catch(() => ({ manage: false, view: false, upload: false }) as any));

  return (
    <div className="flex min-h-screen flex-col bg-neutral-50">
      <header className="sticky top-0 z-10 border-b border-charcoal/10 bg-white/95 backdrop-blur print:hidden">
        <div className="mx-auto flex w-full max-w-3xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex min-w-0 items-center gap-4">
            <Link href="/my" aria-label="Earlydesk — My day" className="shrink-0 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/40">
              <Logo variant="full" height={22} decorative className="hidden min-[400px]:block" />
              <Logo variant="icon" height={30} decorative className="min-[400px]:hidden" />
            </Link>
            {me.state === "ok" && <MyNav placement="top" moments={moments} />}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <div className="flex items-center gap-2 rounded-full bg-neutral-100 px-2 py-1 pr-3">
              <span aria-hidden="true" className="flex h-7 w-7 items-center justify-center rounded-full bg-lilac-100 text-xs font-semibold text-charcoal/70">
                {initials(me.name)}
              </span>
              <span className="max-w-[9rem] truncate text-sm font-medium text-charcoal">{me.staff?.name ?? me.name}</span>
            </div>
            <form action={signOut}>
              <button type="submit" className="btn-ghost" aria-label="Sign out" title="Sign out">
                <LogoutIcon className="h-5 w-5" />
                <span className="hidden sm:inline">Sign out</span>
              </button>
            </form>
          </div>
        </div>
        {isManagement && (
          <div className="border-t border-charcoal/10 bg-lilac-50">
            <p className="mx-auto flex w-full max-w-3xl flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2 text-sm text-charcoal">
              <span>
                You&apos;re signed in as {ROLE_LABEL[me.role]}. These are the pages kaiako see.
              </span>
              <Link href="/dashboard" className="font-medium text-lilac-700 underline-offset-4 hover:underline">
                Back to Earlydesk
              </Link>
            </p>
          </div>
        )}
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 px-4 pb-28 pt-5 sm:pb-12">
        {me.state === "not_ready" ? (
          <SetupNotice
            title="These pages aren't switched on yet"
            body="Earlydesk needs a database update before staff logins work. Once the centre administrator has run it, this page will show today's children, the roster and leave."
          />
        ) : me.state === "not_linked" ? (
          <SetupNotice
            title="Your login isn't set up yet"
            body="Your login hasn't been linked to your staff record, so there's nothing to show here yet. Ask your manager to link it in Settings → Users & access, then sign in again."
          />
        ) : (
          children
        )}
      </main>

      {me.state === "ok" && <MyNav placement="bottom" moments={moments} />}
    </div>
  );
}

function SetupNotice({ title, body }: { title: string; body: string }) {
  return (
    <div className="card mx-auto mt-6 max-w-lg p-6 text-center">
      <h1 className="text-xl font-semibold text-charcoal">{title}</h1>
      <p className="mt-2 text-sm text-charcoal/70">{body}</p>
    </div>
  );
}
