import { handbookResponse } from "@/lib/handbook/respond";

// earlydesk.nz/handbook: the whānau handbook, open to anyone with the link.
// A standalone page, outside the portal: no sign-in, no Earlydesk menu.
// It shows only the copy that has been published (see lib/handbook).
export const dynamic = "force-dynamic";

export async function GET() {
  return handbookResponse(null);
}
