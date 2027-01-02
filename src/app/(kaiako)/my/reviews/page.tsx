import { redirect } from "next/navigation";
import { MyUpdates } from "@/components/staff-update/my-lists";
import { NotReady } from "@/components/staff-update/parts";
import { getMyContext } from "@/lib/data/my";
import { getMyUpdates } from "@/lib/staff-update/data";

export const metadata = { title: "Updates and reviews" };
export const dynamic = "force-dynamic";

export default async function MyReviewsPage() {
  const me = await getMyContext();
  if (!me) redirect("/login?next=/my/reviews");
  if (me.state !== "ok") return null;
  const r = await getMyUpdates();
  if (r.kind !== "ok") return <NotReady kind={r.kind} staff />;
  if (!r.data.linked) return <p className="card p-5 text-[15px] text-charcoal">This login isn&apos;t linked to a staff member, so it has no reviews of its own.</p>;
  return <MyUpdates d={r.data} />;
}
