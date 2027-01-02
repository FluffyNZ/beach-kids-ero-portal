import { LinkEndNotice } from "@/components/staff-update/link-end";
import { LinkHomeView } from "@/components/staff-update/my-lists";
import { byLink } from "@/lib/staff-update/link";
import type { LinkHome } from "@/lib/staff-update/types";

export const dynamic = "force-dynamic";

export default async function UpdateLinkPage({ params }: { params: { token: string } }) {
  if (params.token === "sample") return <LinkEndNotice why="sample" />;
  const r = await byLink<LinkHome>(params.token, "open");
  return r.kind === "ok" ? <LinkHomeView d={r.data} /> : <LinkEndNotice why={r.kind === "end" ? r.why : "failed"} />;
}
