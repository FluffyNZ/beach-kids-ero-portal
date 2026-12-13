import { NextResponse } from "next/server";
import { startCardPayment } from "@/lib/card-payments";
import { getCurrentProfile } from "@/lib/data/profiles";

export const dynamic = "force-dynamic";

// "Pay by card" on a family's payment page. A deliberate button press (a
// POST, never a link), so opening or previewing an email can't start a
// payment. It checks what's still owed (on the invoice, or on the whole
// account if that button was pressed), opens Stripe's own payment page for
// that amount and sends the browser there. Nothing is marked paid here:
// that only happens when Stripe confirms the payment to Earlydesk.
export async function POST(req: Request, { params }: { params: { token: string } }) {
  const origin = new URL(req.url).origin;
  const back = (why: string) => NextResponse.redirect(`${origin}/pay/${encodeURIComponent(params.token)}?card=${why}`, 303);
  let adminId: string | null = null;
  let adminEmail: string | null = null;
  try {
    const profile = (await getCurrentProfile()) as { id: string; role?: string | null; email?: string | null; active?: boolean | null } | null;
    if (profile && profile.role === "admin" && profile.active !== false) {
      adminId = profile.id;
      adminEmail = profile.email ?? null;
    }
  } catch {
    // Nobody signed in: a family using their link.
  }
  // Which button: the whole account balance, or this invoice only.
  let scope: "invoice" | "account" = "invoice";
  try {
    const form = await req.formData();
    if (form.get("scope") === "account") scope = "account";
  } catch {
    // No form body: this invoice only.
  }
  const result = await startCardPayment(params.token, origin, { adminId, adminEmail }, scope);
  if (result.ok) return NextResponse.redirect(result.url, 303);
  return back(result.reason === "confirming" ? "done" : result.reason === "nothing_to_pay" ? "none" : "error");
}
