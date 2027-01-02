import { redirect } from "next/navigation";
import { MyReviewView, WhoBar } from "@/components/staff-update/my-review";
import { NotReady } from "@/components/staff-update/parts";
import { getMyContext } from "@/lib/data/my";
import { getMyReview } from "@/lib/staff-update/data";

// The tab never says which policy: this is often a shared iPad.
export const metadata = { title: "My review" };
export const dynamic = "force-dynamic";

export default async function MyReviewPage({ params }: { params: { id: string } }) {
  const me = await getMyContext();
  if (!me) redirect(`/login?next=${encodeURIComponent(`/my/reviews/${params.id}`)}`);
  if (me.state !== "ok") return null;
  const r = await getMyReview(params.id);
  if (r.kind === "setup" || r.kind === "failed") return <NotReady kind={r.kind} staff />;
  if (r.kind !== "ok" || !r.data.found || !r.data.review) {
    // A forwarded link, or the wrong person on a shared iPad. It says nothing about the review.
    return (
      <div className="mx-auto flex w-full max-w-xl flex-col gap-5" data-my-not-mine>
        <WhoBar name={(r.kind === "ok" && r.data.name) || me.name} next={`/my/reviews/${params.id}`} />
        <h1 className="text-2xl font-bold tracking-tight text-charcoal">This review isn&apos;t for this login</h1>
        <p className="text-[15px] text-charcoal/85">You&apos;re signed in as {(r.kind === "ok" && r.data.name) || me.name}. If that isn&apos;t you, choose Switch account and sign in as yourself. Your own reviews are in <a href="/my/reviews" className="font-medium text-lilac-700 underline underline-offset-4">Updates and reviews</a>.</p>
      </div>
    );
  }
  return <MyReviewView key={`${r.data.review.id}:${r.data.review.state}`} r={r.data.review} name={r.data.name!} threads={r.data.threads ?? []} next={r.data.next ?? null} />;
}
