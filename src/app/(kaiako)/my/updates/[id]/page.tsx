import { redirect } from "next/navigation";
import { MyEditionView } from "@/components/staff-update/my-lists";
import { NotReady } from "@/components/staff-update/parts";
import { getMyContext } from "@/lib/data/my";
import { getMyEdition } from "@/lib/staff-update/data";

export const metadata = { title: "This month at Beach Kids" };
export const dynamic = "force-dynamic";

export default async function MyUpdatePage({ params }: { params: { id: string } }) {
  const me = await getMyContext();
  if (!me) redirect(`/login?next=${encodeURIComponent(`/my/updates/${params.id}`)}`);
  if (me.state !== "ok") return null;
  const r = await getMyEdition(params.id);
  return r.kind === "ok" ? <MyEditionView c={r.data} name={me.staff?.name ?? me.name} /> : <NotReady kind={r.kind} staff />;
}
