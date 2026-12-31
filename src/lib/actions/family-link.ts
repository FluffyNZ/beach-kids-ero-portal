"use server";

// Which family account a child belongs to (p213). One linked account per
// child, chosen by its ID from the accounts that exist, or created on
// purpose. Nothing here runs as a side effect of saving another field, and
// a name that merely looks similar never links or creates anything.
//
// Linking is about who pays. It never gives anyone permission to collect a
// child, and it changes no invoice: invoices already made stay with the
// account they were made for.

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/data/profiles";
import { isManagementRole } from "@/lib/access";
import { matchFamilyAccount } from "@/lib/children/siblings";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ID = /^[A-Za-z0-9-]{1,64}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type FamilyChoice = { id: string; name: string; emailHint: string | null; children: string[] };
export type FamilyLinkPreview =
  | { ok: true; target: FamilyChoice | null; joins: string[]; leavesBehind: string[]; openInvoices: number; same: boolean }
  | { ok: false; error: string };
export type FamilyLinkResult = { ok: true; message: string } | { ok: false; error: string };

async function manager() {
  const profile = await getCurrentProfile();
  if (!profile || !isManagementRole(profile.role) || ("active" in profile && (profile as any).active === false)) return null;
  return profile;
}

/** Enough of an email to tell two accounts apart, without showing the address. */
function hint(email: string | null): string | null {
  if (!email) return null;
  const [user, domain] = email.split("@");
  if (!domain) return null;
  return `${user.slice(0, 2)}…@${domain}`;
}
const first = (n: string) => n.trim().split(/\s+/)[0];

async function accounts() {
  const supabase = createClient();
  const [{ data: payers, error }, { data: kids, error: kidsError }] = await Promise.all([
    supabase.from("bill_payers").select("id, full_name, email").order("full_name", { ascending: true }),
    (supabase.from("children") as any).select("id, full_name, preferred_name, bill_payer_id, status"),
  ]);
  if (error || kidsError) return null;
  const by = new Map<string, string[]>();
  for (const k of (kids ?? []) as any[]) {
    if (!k.bill_payer_id || k.status !== "active") continue;
    by.set(k.bill_payer_id, [...(by.get(k.bill_payer_id) ?? []), first(k.preferred_name || k.full_name)]);
  }
  return { supabase, kids: (kids ?? []) as any[], list: ((payers ?? []) as any[]).map((p) => ({ id: p.id as string, name: p.full_name as string, emailHint: hint(p.email ?? null), children: by.get(p.id) ?? [] })) as FamilyChoice[] };
}

/** The family accounts to choose from, each with enough to tell it apart. */
export async function familyAccountChoices(): Promise<{ ok: true; accounts: FamilyChoice[] } | { ok: false; error: string }> {
  if (!(await manager())) return { ok: false, error: "Only a manager or admin login can change a family account." };
  const a = await accounts();
  if (!a) return { ok: false, error: "Family accounts couldn't be read just now. Refresh and try again." };
  return { ok: true, accounts: a.list };
}

/** What linking this child to that account (or to none) would do. Changes nothing. */
export async function previewFamilyLink(childId: string, billPayerId: string | null): Promise<FamilyLinkPreview> {
  if (!(await manager())) return { ok: false, error: "Only a manager or admin login can change a family account." };
  if (!UUID.test(childId) || (billPayerId !== null && !ID.test(billPayerId))) return { ok: false, error: "Choose a family account." };
  const a = await accounts();
  if (!a) return { ok: false, error: "Family accounts couldn't be read just now. Refresh and try again." };
  const child = a.kids.find((k) => k.id === childId);
  if (!child) return { ok: false, error: "That child couldn't be found." };
  const target = billPayerId ? a.list.find((x) => x.id === billPayerId) ?? null : null;
  if (billPayerId && !target) return { ok: false, error: "That family account couldn't be found. Refresh and choose again." };
  const me = first(child.preferred_name || child.full_name);
  const leavesBehind = child.bill_payer_id ? a.kids.filter((k) => k.bill_payer_id === child.bill_payer_id && k.id !== childId && k.status === "active").map((k) => first(k.preferred_name || k.full_name)) : [];
  let openInvoices = 0;
  if (child.bill_payer_id && child.bill_payer_id !== billPayerId) {
    const { data: drafts } = await (a.supabase.from("invoices") as any).select("id").eq("bill_payer_id", child.bill_payer_id).eq("status", "draft");
    const ids = ((drafts ?? []) as any[]).map((d) => d.id);
    if (ids.length) {
      const { data: lines } = await (a.supabase.from("invoice_line_items") as any).select("invoice_id").eq("child_id", childId).in("invoice_id", ids);
      openInvoices = new Set(((lines ?? []) as any[]).map((l) => l.invoice_id)).size;
    }
  }
  return { ok: true, target, joins: target ? target.children.filter((n) => n !== me || child.bill_payer_id !== target.id) : [], leavesBehind, openInvoices, same: (child.bill_payer_id ?? null) === billPayerId };
}

function refresh(childId: string) {
  for (const path of [`/children/${childId}`, "/children", "/finances/fees", "/finances/clients", "/finances"]) revalidatePath(path);
}

/** Links a child to an existing account by its ID. Refused if the child's account changed since the screen was opened. */
export async function linkChildToFamily(input: { childId: string; billPayerId: string | null; expectedCurrentId: string | null }): Promise<FamilyLinkResult> {
  if (!(await manager())) return { ok: false, error: "Only a manager or admin login can change a family account." };
  if (!UUID.test(input.childId) || (input.billPayerId !== null && !ID.test(input.billPayerId))) return { ok: false, error: "Choose a family account." };
  const supabase = createClient();
  const { data: child } = await (supabase.from("children") as any).select("id, bill_payer_id").eq("id", input.childId).maybeSingle();
  if (!child) return { ok: false, error: "That child couldn't be found." };
  if ((child.bill_payer_id ?? null) !== (input.expectedCurrentId ?? null)) return { ok: false, error: "This child's family account was changed by someone else just now. Refresh and check it before changing it again." };
  if ((child.bill_payer_id ?? null) === input.billPayerId) return { ok: false, error: "That's already their family account." };
  if (input.billPayerId) {
    const { data: payer } = await supabase.from("bill_payers").select("id").eq("id", input.billPayerId).maybeSingle();
    if (!payer) return { ok: false, error: "That family account couldn't be found. Refresh and choose again." };
  }
  const patch: Record<string, unknown> = { bill_payer_id: input.billPayerId };
  if (input.billPayerId) patch.bill_payer_unlisted_note = null;
  let q = (supabase.from("children") as any).update(patch).eq("id", input.childId);
  q = input.expectedCurrentId ? q.eq("bill_payer_id", input.expectedCurrentId) : q.is("bill_payer_id", null);
  const { data, error } = await q.select("id");
  if (error || ((data ?? []) as any[]).length !== 1) return { ok: false, error: "The family account couldn't be changed, so it's as it was. Refresh and try again." };
  refresh(input.childId);
  return { ok: true, message: input.billPayerId ? "Family account linked. Invoices already made stay where they are." : "Family account unlinked. Fees can't be invoiced until an account is linked." };
}

/** Creates a new family account on purpose and links the child to it. Never used to correct a spelling. */
export async function createFamilyForChild(input: { childId: string; name: string; email: string; phone: string; expectedCurrentId: string | null; confirmSeparate: boolean }): Promise<FamilyLinkResult | { ok: false; error: string; existing: FamilyChoice }> {
  const me = await manager();
  if (!me) return { ok: false, error: "Only a manager or admin login can change a family account." };
  const name = String(input.name ?? "").replace(/\s+/g, " ").trim();
  const email = String(input.email ?? "").trim();
  const phone = String(input.phone ?? "").trim();
  if (!UUID.test(input.childId)) return { ok: false, error: "Refresh the page and try again." };
  if (name.length < 2 || name.length > 120) return { ok: false, error: "Enter the name of the person who pays." };
  if (email && !EMAIL.test(email)) return { ok: false, error: "Check the email address." };
  if (phone.length > 40) return { ok: false, error: "Check the phone number." };
  const a = await accounts();
  if (!a) return { ok: false, error: "Family accounts couldn't be read just now. Refresh and try again." };
  const child = a.kids.find((k) => k.id === input.childId);
  if (!child) return { ok: false, error: "That child couldn't be found." };
  if ((child.bill_payer_id ?? null) !== (input.expectedCurrentId ?? null)) return { ok: false, error: "This child's family account was changed by someone else just now. Refresh and check it." };
  const match = matchFamilyAccount(name, a.list.map((x) => ({ id: x.id, full_name: x.name })) as any);
  if (match && !input.confirmSeparate) {
    const existing = a.list.find((x) => x.id === (match as any).id)!;
    return { ok: false, error: "A family account with this name already exists. Choose it from the list, or confirm this is a different family.", existing };
  }
  const { data: created, error } = await (a.supabase.from("bill_payers") as any).insert({ full_name: name, email: email || null, phone: phone || null, created_by: me.id }).select("id").single();
  if (error || !created) return { ok: false, error: "The family account couldn't be created. Nothing was changed." };
  let q = (a.supabase.from("children") as any).update({ bill_payer_id: created.id, bill_payer_unlisted_note: null }).eq("id", input.childId);
  q = input.expectedCurrentId ? q.eq("bill_payer_id", input.expectedCurrentId) : q.is("bill_payer_id", null);
  const { data, error: linkError } = await q.select("id");
  if (linkError || ((data ?? []) as any[]).length !== 1) return { ok: false, error: "The new family account was created but this child couldn't be linked to it. Choose it from the list to finish." };
  refresh(input.childId);
  return { ok: true, message: "New family account created and linked." };
}
