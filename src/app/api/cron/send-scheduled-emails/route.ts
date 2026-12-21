import { revalidatePath } from "next/cache";
import { NextRequest, NextResponse } from "next/server";
import { sendScheduledEmails } from "@/lib/email/send-scheduled";
import { releaseScheduledWelcomes } from "@/lib/onboarding/release";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Called every minute by the Supabase scheduler (migration 0110), only when
// a scheduled email is due. Outside the login wall like the other /api/cron
// routes, so it checks CRON_SECRET itself.
async function run(request: NextRequest) {
  const authHeader = request.headers.get("authorization");
  if (!process.env.CRON_SECRET || authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const db = createAdminClient();
    const result = await sendScheduledEmails(db);
    // Scheduled family welcomes (0154): their own release path, never the ordinary sender.
    const welcomes = await releaseScheduledWelcomes(db).catch((e) => ({ due: 0, sent: [], held: [{ id: "-", reason: e instanceof Error ? e.message : "Couldn't release welcomes" }], partial: [] }));
    if (result.due > 0 || welcomes.due > 0) {
      revalidatePath("/email");
      revalidatePath("/email/scheduled");
      revalidatePath("/email/sent");
      revalidatePath("/email/history");
      revalidatePath("/children/welcome");
      revalidatePath("/dashboard");
    }
    // Ids and counts only: never names, addresses or content.
    return NextResponse.json({ ok: result.failed.length === 0 && welcomes.held.length === 0, ...result, welcomes: { due: welcomes.due, sent: welcomes.sent.length, held: welcomes.held.length, partial: welcomes.partial.length } }, { status: 200 });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : "Unknown error" }, { status: 500 });
  }
}

export const GET = run;
export const POST = run;
