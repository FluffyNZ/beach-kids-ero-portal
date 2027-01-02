import { revalidatePath } from "next/cache";
import { NextRequest, NextResponse } from "next/server";
import { runStaffUpdates } from "@/lib/staff-update/deliver";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Called by the Supabase scheduler (0167) only when there's a draft to
// prepare, an approved staff update to release, a reminder or an unsent copy.
// Outside the login wall like the other /api/cron routes, so it checks
// CRON_SECRET itself.
async function run(request: NextRequest) {
  if (!process.env.CRON_SECRET || request.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const r = await runStaffUpdates(createAdminClient());
    if (r.prepared || r.released || r.held || r.sent || r.failed) {
      revalidatePath("/email", "layout");
      revalidatePath("/my", "layout");
    }
    // Counts only: never names, addresses or anything anyone wrote.
    return NextResponse.json({ ok: r.held === 0 && r.failed === 0, ...r });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : "Unknown error" }, { status: 500 });
  }
}

export const GET = run;
export const POST = run;
