import Link from "next/link";
import { getPhotoSettings } from "@/lib/data/moments";
import { ActivityList, PhotoAccessList } from "@/components/moments/photo-settings";

export const metadata = { title: "Photo settings" };
export const dynamic = "force-dynamic";

/** Photos → Settings (stage 3): photo access for each login, and activities. Admin logins only. */
export default async function PhotoSettingsPage() {
  const s = await getPhotoSettings();
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <nav aria-label="Breadcrumb" className="text-sm text-charcoal/70">
        <Link href="/photos" className="hover:underline">
          Photos
        </Link>{" "}
        › <span className="font-medium text-charcoal">Settings</span>
      </nav>
      <h1 className="text-2xl font-bold tracking-tight text-charcoal">Photo settings</h1>
      {!s ? (
        <p className="card p-5 text-sm text-charcoal/70" data-photos-refused>
          Only admin logins can change photo settings. (If you are an admin, the latest database update, migration 0125, may need to be run first.)
        </p>
      ) : (
        <>
          <section aria-labelledby="access-heading" className="flex flex-col gap-3">
            <div>
              <h2 id="access-heading" className="text-lg font-semibold text-charcoal">
                Who can use photos
              </h2>
              <p className="text-sm text-charcoal/70">Nothing is switched on until you choose it here. Staff only ever see their own rooms. Nothing is shared with families.</p>
            </div>
            <PhotoAccessList logins={s.logins} rooms={s.rooms} />
          </section>
          <section aria-labelledby="activities-heading" className="flex flex-col gap-3">
            <div>
              <h2 id="activities-heading" className="text-lg font-semibold text-charcoal">
                Activities
              </h2>
              <p className="text-sm text-charcoal/70">Staff can pick one when they share a moment. It&apos;s optional.</p>
            </div>
            <ActivityList activities={s.activities} />
          </section>
        </>
      )}
    </div>
  );
}
