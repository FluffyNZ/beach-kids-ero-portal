import { MomentFeed } from "@/components/moments/moment-feed";
import { getPhotoAccess } from "@/lib/data/photo-access";
import { getFeed, getMyMoments } from "@/lib/data/moments";
import { anyPhotoAccess, roomAllowed } from "@/lib/photos/access";
import { isUuid } from "@/lib/photos/rules";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Moments" };
export const dynamic = "force-dynamic";

/** Moments for kaiako (Photos stage 3): the centre's internal feed, and sharing. */
export default async function MyMomentsPage({ searchParams = {} }: { searchParams?: Record<string, string | undefined> }) {
  const access = await getPhotoAccess();
  if (!anyPhotoAccess(access)) {
    return (
      <p className="card mx-auto mt-6 max-w-lg p-5 text-sm text-charcoal/70" data-photos-refused>
        Moments aren&apos;t switched on for your login. Ask your manager if you&apos;d like to share or see photos.
      </p>
    );
  }
  const room = isUuid(searchParams.room) ? searchParams.room : null;
  const activity = isUuid(searchParams.activity) ? searchParams.activity : null;
  const supabase = createClient();
  const [feed, mine, { data: rooms }, { data: acts }] = await Promise.all([
    getFeed({ room, activity }).catch(() => ({ posts: [], next: null })),
    getMyMoments(),
    supabase.from("roster_rooms").select("id, name, sort_order").order("sort_order"),
    (supabase.from("photo_activities") as any).select("id, name, sort_order").eq("active", true).order("sort_order"),
  ]);
  const shared = searchParams.shared === "published" ? "Shared. Your moment is in the feed." : searchParams.shared === "submitted" ? "Sent for review. A manager will publish it." : null;
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-charcoal">Moments</h1>
        <p className="text-sm text-charcoal/60">Photos shared by the team. Only staff can see them.</p>
      </div>
      <MomentFeed
        initial={feed}
        composeHref="/my/moments/new"
        basePath="/my/moments"
        rooms={((rooms ?? []) as any[]).filter((r) => roomAllowed(access, r.id) && String(r.name).toLowerCase() !== "float").map((r) => ({ id: r.id, name: r.name }))}
        activities={((acts ?? []) as any[]).map((a) => ({ id: a.id, name: a.name }))}
        filter={{ room, activity }}
        mine={mine}
        canShare={access.upload}
        notice={shared}
      />
    </div>
  );
}
