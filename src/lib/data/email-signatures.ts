import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentProfile } from "@/lib/data/profiles";
import { getInboxAccess, getComposeSetup } from "@/lib/data/inbox";
import { getBillingSettings } from "@/lib/invoices/billing-settings";
import { getAiWritingSettings } from "@/lib/data/ai-writing";
import { normaliseFields, type CentreProfile, type SignatureDesign, type SignatureScope, type SignatureUse, type StaffProfile } from "@/lib/signatures/design";
import type { SignatureSetup } from "@/lib/signatures/compose";

// Email signatures (0136). The table is closed to browsers, like the
// inbox's own tables: this server code checks who is asking first, then
// reads with the service role.
//   * Admins see and edit every signature.
//   * Anyone else with Business Inbox access and a linked staff record sees
//     the centre and mailbox signatures (to preview) and edits only their own.

export type SignatureAuth = { kind: "admin"; userId: string; staffId: string | null; name: string } | { kind: "own"; userId: string; staffId: string; name: string };

export async function signatureAuth(): Promise<SignatureAuth | null> {
  const me = (await getCurrentProfile()) as { id: string; role?: string | null; active?: boolean | null; staff_id?: string | null; full_name?: string | null } | null;
  if (!me || me.active === false) return null;
  if (me.role === "admin") return { kind: "admin", userId: me.id, staffId: me.staff_id ?? null, name: me.full_name ?? "" };
  if (!me.staff_id) return null;
  const access = await getInboxAccess(me as any);
  return access.allowed ? { kind: "own", userId: me.id, staffId: me.staff_id, name: me.full_name ?? "" } : null;
}

type DesignRow = { id: string; scope: SignatureScope; staff_id: string | null; mailbox: string | null; use_for: SignatureUse; fields: unknown; others_may_use: boolean; version: number; updated_at: string | null };

export const DESIGN_COLS = "id, scope, staff_id, mailbox, use_for, fields, others_may_use, version, updated_at";

export function designFromRow(r: DesignRow): SignatureDesign {
  return { id: r.id, scope: r.scope, staffId: r.staff_id, mailbox: r.mailbox, useFor: r.use_for, fields: normaliseFields(r.fields, r.scope), othersMayUse: Boolean(r.others_may_use), version: r.version, updatedAt: r.updated_at };
}

export const notReady = (m: string | undefined) => /email_signature_designs/.test(m ?? "") && /does not exist|schema cache|not find/i.test(m ?? "");

export type SignatureStaff = StaffProfile & { oldSignOff: string | null };

export type SignaturesPageData =
  | { state: "not_authorised" }
  | { state: "needs_update" }
  | { state: "error"; message: string }
  | {
      state: "ready";
      me: { isAdmin: boolean; staffId: string | null; name: string };
      centre: CentreProfile;
      aiSignOff: string | null;
      staff: SignatureStaff[];
      designs: SignatureDesign[];
      /** The inbox's "Send mail as" addresses (admins), for mailbox defaults and the preview. */
      mailboxes: string[];
      mailboxNote: string | null;
    };

export async function getSignaturesPage(): Promise<SignaturesPageData> {
  const auth = await signatureAuth();
  if (!auth) return { state: "not_authorised" };
  const admin = createAdminClient() as any;
  const designsRes = await admin.from("email_signature_designs").select(DESIGN_COLS).is("archived_at", null);
  if (designsRes.error) return notReady(designsRes.error.message) ? { state: "needs_update" } : { state: "error", message: designsRes.error.message };
  const staffQuery = admin.from("staff").select("id, full_name, role, mobile_phone, email, status").eq("status", "active").order("full_name");
  const [staffRes, oldRes, billing, ai] = await Promise.all([
    auth.kind === "admin" ? staffQuery : admin.from("staff").select("id, full_name, role, mobile_phone, email, status").eq("id", auth.staffId),
    admin.from("email_signatures").select("staff_id, signature"),
    getBillingSettings(admin).catch(() => null),
    getAiWritingSettings(admin).catch(() => null),
  ]);
  if (staffRes.error) return { state: "error", message: staffRes.error.message };
  const old = new Map<string, string>(((oldRes.error ? [] : oldRes.data ?? []) as Array<{ staff_id: string; signature: string }>).map((r) => [r.staff_id, r.signature]));
  const staff: SignatureStaff[] = ((staffRes.data ?? []) as Array<{ id: string; full_name: string; role: string | null; mobile_phone: string | null; email: string | null }>).map((s) => ({
    id: s.id,
    name: s.full_name,
    role: s.role,
    mobile: s.mobile_phone,
    email: s.email,
    oldSignOff: old.get(s.id) ?? null,
  }));
  const all = ((designsRes.data ?? []) as DesignRow[]).map(designFromRow);
  const designs = auth.kind === "admin" ? all : all.filter((d) => d.scope !== "staff" || d.staffId === auth.staffId);

  let mailboxes = Array.from(new Set(all.filter((d) => d.scope === "mailbox").map((d) => d.mailbox as string)));
  let mailboxNote: string | null = null;
  try {
    const setup = await getComposeSetup();
    const choices = setup?.send?.choices.map((c) => c.email.toLowerCase()) ?? [];
    mailboxes = Array.from(new Set([...choices, ...mailboxes])).sort();
    if (!setup) mailboxNote = "The Business Inbox isn't connected, so its addresses can't be listed yet.";
    else if (!setup.send) mailboxNote = setup.error ?? "The Business Inbox needs reconnecting before its addresses can be listed.";
  } catch {
    mailboxNote = "The Business Inbox's addresses couldn't be read just now.";
  }

  return {
    state: "ready",
    me: { isAdmin: auth.kind === "admin", staffId: auth.staffId, name: auth.name },
    centre: { centreName: billing?.centreName ?? "Beach Kids Waihi", phone: billing?.phone ?? null, email: billing?.email ?? null, address: billing?.address ?? null },
    aiSignOff: ai?.signOff ?? null,
    staff,
    designs,
    mailboxes,
    mailboxNote,
  };
}

// ---------------------------------------------------------------------------
// Stage 2: the Business Inbox composer
// ---------------------------------------------------------------------------

/**
 * The signatures this login may use in the Business Inbox, and what fills
 * them in. Null when signatures can't be used (0136 not applied, or no
 * inbox access): the composer then sends without one, as before.
 */
export async function getSignatureSetup(): Promise<SignatureSetup | null> {
  const me = (await getCurrentProfile()) as { id: string; role?: string | null; active?: boolean | null; staff_id?: string | null } | null;
  if (!me || me.active === false) return null;
  const access = await getInboxAccess(me as any);
  if (!access.allowed) return null;
  const admin = createAdminClient() as any;
  const res = await admin.from("email_signature_designs").select(DESIGN_COLS).is("archived_at", null);
  if (res.error) return null;
  const myStaffId = me.staff_id ?? null;
  const designs = ((res.data ?? []) as DesignRow[]).map(designFromRow).filter((d) => d.scope !== "staff" || d.staffId === myStaffId || d.othersMayUse);
  const staffIds = Array.from(new Set(designs.map((d) => d.staffId).filter((x): x is string => Boolean(x))));
  const [staffRes, billing, ai] = await Promise.all([
    staffIds.length ? admin.from("staff").select("id, full_name, role, mobile_phone, email").in("id", staffIds) : Promise.resolve({ data: [] }),
    getBillingSettings(admin).catch(() => null),
    getAiWritingSettings(admin).catch(() => null),
  ]);
  return {
    myStaffId,
    centre: { centreName: billing?.centreName ?? "Beach Kids Waihi", phone: billing?.phone ?? null, email: billing?.email ?? null, address: billing?.address ?? null },
    aiSignOff: ai?.signOff ?? null,
    designs,
    staff: ((staffRes.data ?? []) as Array<{ id: string; full_name: string; role: string | null; mobile_phone: string | null; email: string | null }>).map((s) => ({ id: s.id, name: s.full_name, role: s.role, mobile: s.mobile_phone, email: s.email })),
  };
}
