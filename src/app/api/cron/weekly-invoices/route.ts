import { revalidatePath } from "next/cache";
import { NextRequest, NextResponse } from "next/server";
import { createWeeklyDraftInvoices, recordWeeklyInvoiceRun } from "@/lib/cron/weekly-invoices";
import { postAutomaticCharges, type AutoPostResult } from "@/lib/cron/auto-post";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Triggered by Vercel Cron (see vercel.json) every Tuesday morning NZ
// time. It drafts the week's invoices, then posts the charge for any family
// set to "post automatically". While weekly fees are paused it does neither. Not behind the normal login wall — a cron request carries no user
// session at all — so this route is public in middleware.ts (the
// "/api/cron" prefix) and instead checks this shared secret itself.
// Vercel automatically sends "Authorization: Bearer $CRON_SECRET" on cron
// invocations once CRON_SECRET is set as a project environment variable;
// anyone else calling this URL without that exact header gets a 401.
//
// Responds 500 whenever any family couldn't be drafted (or nothing could be
// read at all), so a bad run shows as an error in Vercel instead of a
// quiet success. Each run is also recorded for Settings.
export async function GET(request: NextRequest) {
  const authHeader = request.headers.get("authorization");
  if (!process.env.CRON_SECRET || authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const startedAt = new Date().toISOString();
  try {
    const result = await createWeeklyDraftInvoices();
    // Then post that week's charge for families set to post automatically (0106).
    let autoPost: AutoPostResult = { posted: [], waiting: [], failed: [] };
    try {
      if (!result.paused) autoPost = await postAutomaticCharges(result.weekStartDate);
    } catch (err) {
      autoPost.failed.push({ number: "(all)", reason: err instanceof Error ? err.message : String(err) });
    }
    if (autoPost.failed.length) result.failed.push(...autoPost.failed.map((f) => ({ billPayerName: `Automatic posting ${f.number}`, error: f.reason })));
    await recordWeeklyInvoiceRun({ startedAt, result, error: null });
    revalidatePath("/finances/invoices");
    revalidatePath("/finances/fees");
    revalidatePath("/settings");
    const ok = result.failed.length === 0;
    return NextResponse.json({ ok, ...result, autoPost }, { status: ok ? 200 : 500 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    await recordWeeklyInvoiceRun({ startedAt, result: null, error: message });
    revalidatePath("/settings");
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
