"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { managementOnly } from "@/lib/data/profiles";
import { siblingPlan, type SiblingPlan, type SiblingSide } from "@/lib/children/siblings";

// "Add a sibling" (12 December 2026): siblings are children on the same
// family account, so adding one moves one child onto the other's account.
// That also gives the sibling discount and puts both children's fees on one
// family's invoices from now on. Invoices already issued are never changed.

export type SiblingCandidate = { id: string; name: string; accountName: string | null; status: "active" | "left" };
export type SiblingResult = { ok: true; plan: SiblingPlan; done: boolean; message?: string } | { ok: false; error: string };

async function sides(childId: string, siblingId: string) {
  const supabase = createClient();
  const [{ data: kids, error }, { data: accounts }] = await Promise.all([
    supabase.from("children").select("id, full_name, bill_payer_id, status"),
    supabase.from("bill_payers").select("id, full_name"),
  ]);
  if (error) return null;
  const accountName = new Map<string, string>(((accounts ?? []) as Array<{ id: string; full_name: string }>).map((a): [string, string] => [a.id, a.full_name]));
  const all = (kids ?? []) as Array<{ id: string; full_name: string; bill_payer_id: string | null; status: string }>;
  const side = (id: string): SiblingSide | null => {
    const k = all.find((x) => x.id === id);
    return k ? { id: k.id, name: k.full_name, accountId: k.bill_payer_id, accountName: k.bill_payer_id ? accountName.get(k.bill_payer_id) ?? null : null } : null;
  };
  // Only enrolled children count as being "left behind" on an account.
  const everyone = all.filter((k) => k.status === "active").map((k) => ({ id: k.id, name: k.full_name, accountId: k.bill_payer_id }));
  return { child: side(childId), sibling: side(siblingId), everyone };
}

/** Children who could be added as this child's sibling: everyone not already on the same family account. */
export async function listSiblingCandidates(childId: string): Promise<{ ok: true; children: SiblingCandidate[] } | { ok: false; error: string }> {
  const refused = await managementOnly();
  if (refused) return { ok: false, error: refused };
  const supabase = createClient();
  const [{ data: kids, error }, { data: accounts }] = await Promise.all([
    supabase.from("children").select("id, full_name, bill_payer_id, status").order("full_name", { ascending: true }),
    supabase.from("bill_payers").select("id, full_name"),
  ]);
  if (error) return { ok: false, error: "The list of children couldn't be loaded. Try again in a moment." };
  const all = (kids ?? []) as Array<{ id: string; full_name: string; bill_payer_id: string | null; status: "active" | "left" }>;
  const me = all.find((k) => k.id === childId);
  if (!me) return { ok: false, error: "Child not found." };
  const accountName = new Map<string, string>(((accounts ?? []) as Array<{ id: string; full_name: string }>).map((a): [string, string] => [a.id, a.full_name]));
  return {
    ok: true,
    children: all
      .filter((k) => k.id !== childId && !(me.bill_payer_id && k.bill_payer_id === me.bill_payer_id))
      .map((k) => ({ id: k.id, name: k.full_name, accountName: k.bill_payer_id ? accountName.get(k.bill_payer_id) ?? null : null, status: k.status }))
      .sort((a, b) => Number(a.status !== "active") - Number(b.status !== "active") || a.name.localeCompare(b.name, "en-NZ", { sensitivity: "base" })),
  };
}

/**
 * Works out (and, with confirm, makes) the change: one child moves onto the
 * other's family account. Without confirm nothing is saved — the plan comes
 * back to be shown first. When both children have different accounts,
 * accountId says which one to keep.
 */
export async function addSibling(input: { childId: string; siblingId: string; accountId?: string | null; confirm?: boolean }): Promise<SiblingResult> {
  const refused = await managementOnly();
  if (refused) return { ok: false, error: refused };
  const found = await sides(input.childId, input.siblingId);
  if (!found || !found.child || !found.sibling) return { ok: false, error: "That child couldn't be found. Refresh and try again." };
  const plan = siblingPlan(found.child, found.sibling, found.everyone, input.accountId ?? null);
  if (plan.kind !== "move" || !input.confirm) return { ok: true, plan, done: false };

  const supabase = createClient();
  const { data, error } = await (supabase.from("children") as any)
    .update({ bill_payer_id: plan.toAccountId, bill_payer_unlisted_note: null })
    .eq("id", plan.moveChildId)
    .select("id");
  if (error || !data?.length) return { ok: false, error: "The change couldn't be saved. Check the connection and try again." };
  for (const id of [input.childId, input.siblingId]) revalidatePath(`/children/${id}`);
  revalidatePath("/children");
  revalidatePath("/finances/fees");
  return { ok: true, plan, done: true, message: `${found.child.name} and ${found.sibling.name} are now siblings, on the ${plan.toAccountName} family account.` };
}
