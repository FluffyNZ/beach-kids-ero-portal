import { revalidatePath } from "next/cache";
import { NextRequest, NextResponse } from "next/server";
import { runMorningEmail } from "@/lib/home/morning-send";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Called by the Supabase scheduler (0133) on the hour around 7am NZ time.
// Only the call at 7am on a weekday sends, once a day, to admins who turned
// the morning email on in Settings. Outside the login wall like the other
// /api/cron routes, so it checks CRON_SECRET itself.
async function run(request: NextRequest) {
  const authHeader = request.headers.get("authorization");
  if (!process.env.CRON_SECRET || authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const result = await runMorningEmail();
    if (result.outcome === "sent") revalidatePath("/settings");
    // Counts only: no addresses or names in the response.
    return NextResponse.json({ ok: result.failed.length === 0, outcome: result.outcome, date: result.date, sent: result.sent, failed: result.failed.length }, { status: result.failed.length ? 500 : 200 });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : "Unknown error" }, { status: 500 });
  }
}

export const GET = run;
export const POST = run;
