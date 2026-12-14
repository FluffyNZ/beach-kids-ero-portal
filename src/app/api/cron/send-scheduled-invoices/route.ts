import { revalidatePath } from "next/cache";
import { NextRequest, NextResponse } from "next/server";
import { recordScheduledSendRun, sendScheduledInvoices } from "@/lib/cron/send-scheduled-invoices";
import { sendScheduledFamilyBoost } from "@/lib/familyboost/deliver";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Called every 5 minutes by the Supabase scheduler (migration 0099) when
// an approved invoice's scheduled time has passed. Like the weekly drafts
// route, it's outside the login wall and checks CRON_SECRET itself.
async function run(request: NextRequest) {
  const authHeader = request.headers.get("authorization");
  if (!process.env.CRON_SECRET || authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const startedAt = new Date().toISOString();
  try {
    const result = await sendScheduledInvoices();
    await recordScheduledSendRun(startedAt, result, null);
    if (result.due > 0) {
      revalidatePath("/finances/invoices");
      revalidatePath("/finances/statements");
    }
    // Then any FamilyBoost statements scheduled to go (0108).
    const familyboost = await sendScheduledFamilyBoost(createAdminClient()).catch((e) => ({ due: 0, sent: [] as string[], failed: [{ number: "(all)", reason: e instanceof Error ? e.message : String(e) }] }));
    if (familyboost.due > 0) revalidatePath("/finances/familyboost");
    return NextResponse.json({ ok: result.failed.length === 0 && familyboost.failed.length === 0, ...result, familyboost }, { status: 200 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    await recordScheduledSendRun(startedAt, null, message);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

export const GET = run;
export const POST = run;
