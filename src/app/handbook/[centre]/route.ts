import { handbookResponse } from "@/lib/handbook/respond";

// earlydesk.nz/handbook/<centre>: a named handbook, for when there is more
// than one centre. Beach Kids' own is at /handbook/beach-kids as well as the
// plain /handbook. An address that doesn't exist, or isn't published, shows
// the same "not available" page and nothing else.
export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: { centre: string } }) {
  return handbookResponse(typeof params.centre === "string" ? params.centre : "");
}
