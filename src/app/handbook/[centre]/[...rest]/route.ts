import { handbookUnavailable } from "@/lib/handbook/respond";

// Anything deeper than /handbook/<centre> isn't a page. It gets the
// handbook's own plain "not available" page rather than an Earlydesk one,
// so nothing under /handbook ever shows a sign-in prompt or a way in.
export const dynamic = "force-dynamic";

export async function GET() {
  return handbookUnavailable();
}
