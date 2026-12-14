import { revalidatePath } from "next/cache";
import { NextRequest, NextResponse } from "next/server";
import { sendScheduledEmails } from "@/lib/email/send-scheduled";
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
    const result = await sendScheduledEmails(createAdminClient());
    if (result.due > 0) {
      revalidatePath("/email");
      revalidatePath("/email/history");
      revalidatePath("/dashboard");
    }
    return NextResponse.json({ ok: result.failed.length === 0, ...result }, { status: 200 });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : "Unknown error" }, { status: 500 });
  }
}

export const GET = run;
export const POST = run;
