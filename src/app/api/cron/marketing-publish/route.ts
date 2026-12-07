import { revalidatePath } from "next/cache";
import { NextRequest, NextResponse } from "next/server";
import { processDueMarketingPosts } from "@/lib/cron/marketing-publisher";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Triggered by Vercel Cron (see vercel.json) once a day — Vercel's Hobby
// plan allows daily jobs only, started some time within the scheduled hour
// (see src/lib/marketing/publish-schedule.ts, which the app uses to show
// the real publish time). This is what makes scheduled posts go out with
// nobody's browser open, and it's the only way Instagram posts go out at
// all, since Instagram has no scheduling of its own. Same shared-secret pattern as
// weekly-invoices: public in middleware.ts (the "/api/cron" prefix), auth
// checked here instead via the CRON_SECRET Vercel sends automatically.
export async function GET(request: NextRequest) {
  const authHeader = request.headers.get("authorization");
  if (!process.env.CRON_SECRET || authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const result = await processDueMarketingPosts();
    for (const p of ["/marketing", "/marketing/planner", "/marketing/posts"]) revalidatePath(p);
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
