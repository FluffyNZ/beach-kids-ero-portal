"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isManagementLogin } from "@/lib/data/profiles";
import { getWelcomePrepare } from "@/lib/data/onboarding";
import { recipientOptions } from "@/lib/onboarding/welcome";

// Family onboarding emails (0141). Saving a draft never sends anything;
// approving, scheduling and sending come in stage 2.

export type OnboardingResult = { ok: true; id: string; version?: number } | { ok: false; error: string };

const MESSAGES: Record<string, string> = {
  onboarding_not_authorised: "This needs a manager or admin login.",
  onboarding_no_family: "That family account couldn't be found.",
  onboarding_no_children: "Choose at least one child.",
  onboarding_too_many_children: "A welcome email can cover up to 6 children.",
  onboarding_child_not_in_family: "Every child must be on this family account.",
  onboarding_no_recipients: "Choose at least one recipient.",
  onboarding_too_many_recipients: "Choose up to 10 recipients.",
  onboarding_bad_recipient: "A recipient isn't the bill payer or a contact of these children.",
  onboarding_recipient_restricted: "A recipient has an access restriction for one of the children.",
  onboarding_not_found: "That welcome email couldn't be found.",
  onboarding_not_draft: "Only a draft can be changed.",
  onboarding_changed_elsewhere: "Someone else changed this while you were editing. Reload the page and try again.",
  onboarding_child_already_included: "One of the children is already in another welcome email. Open that one instead.",
  onboarding_reason_required: "Give a reason.",
  onboarding_not_cancellable: "A sent email can't be cancelled.",
  onboarding_bad_step: "That onboarding step isn't available.",
};

function friendly(message: string | undefined): string {
  const code = Object.keys(MESSAGES).find((k) => (message ?? "").includes(k));
  if (code) return MESSAGES[code];
  if (/family_onboarding|schema cache|does not exist/i.test(message ?? "")) return "Welcome emails need the latest database update (0141).";
  return `Couldn't save: ${message ?? "unknown error"}`;
}

export type WelcomeDraftInput = {
  familyId: string;
  id: string | null;
  childIds: string[];
  recipientKeys: string[];
  sectionsOff: string[];
  settling: Record<string, string[]>;
  includeFees: boolean;
  version: number | null;
};

/** Saves the welcome email as a draft. Recipients are worked out again here from the family's records, never taken from the page. */
export async function saveWelcomeDraft(input: WelcomeDraftInput): Promise<OnboardingResult> {
  if (!(await isManagementLogin())) return { ok: false, error: MESSAGES.onboarding_not_authorised };
  const data = await getWelcomePrepare({ familyId: input.familyId });
  if (data.state === "not_authorised") return { ok: false, error: MESSAGES.onboarding_not_authorised };
  if (data.state === "needs_update") return { ok: false, error: friendly("family_onboarding schema cache") };
  if (data.state !== "ready") return { ok: false, error: data.state === "error" ? data.message : MESSAGES.onboarding_no_family };
  const childIds = Array.from(new Set(input.childIds)).filter((id) => data.children.some((c) => c.id === id));
  if (childIds.length !== new Set(input.childIds).size) return { ok: false, error: MESSAGES.onboarding_child_not_in_family };
  const options = recipientOptions({ selected: childIds, contacts: data.contacts, billPayer: { name: data.family.name, email: data.family.email } });
  const chosen = options.filter((o) => input.recipientKeys.includes(o.key) && !o.blocked);
  if (chosen.length !== new Set(input.recipientKeys).size) return { ok: false, error: MESSAGES.onboarding_bad_recipient };
  const settling: Record<string, string[]> = {};
  for (const id of childIds) {
    const lines = (input.settling[id] ?? []).map((l) => String(l).trim().slice(0, 120)).filter(Boolean).slice(0, 8);
    if (lines.length) settling[id] = lines;
  }
  const sectionIds = new Set(data.template.blocks.map((b) => b.id));
  const { data: id, error } = await (createClient() as any).rpc("family_onboarding_save", {
    p_id: input.id,
    p_bill_payer_id: input.familyId,
    p_step: "enrolment_confirmed",
    p_child_ids: childIds,
    p_recipients: chosen.map((r) => ({ key: r.key, name: r.name, email: r.email, childIds: r.childIds, billing: r.billing })),
    p_sections_off: input.sectionsOff.filter((s) => sectionIds.has(s)),
    p_settling: settling,
    p_include_fees: input.includeFees,
    p_expected_version: input.version,
  });
  if (error) return { ok: false, error: friendly(error.message) };
  revalidatePath("/children/welcome");
  for (const c of childIds) revalidatePath(`/children/${c}`);
  return { ok: true, id: String(id) };
}

export async function cancelWelcome(input: { id: string; reason: string }): Promise<OnboardingResult> {
  if (!(await isManagementLogin())) return { ok: false, error: MESSAGES.onboarding_not_authorised };
  if (!input.reason?.trim()) return { ok: false, error: MESSAGES.onboarding_reason_required };
  const { error } = await (createClient() as any).rpc("family_onboarding_cancel", { p_id: input.id, p_reason: input.reason });
  if (error) return { ok: false, error: friendly(error.message) };
  revalidatePath("/children/welcome");
  return { ok: true, id: input.id };
}

/** Whether a staff member appears in "Meet your teachers" in family emails. */
export async function setStaffInFamilyEmails(input: { staffId: string; show: boolean }): Promise<OnboardingResult> {
  if (!(await isManagementLogin())) return { ok: false, error: MESSAGES.onboarding_not_authorised };
  const { error } = await (createClient() as any).rpc("staff_family_email_set", { p_staff_id: input.staffId, p_show: input.show });
  if (error) return { ok: false, error: friendly(error.message) };
  revalidatePath(`/staff/${input.staffId}`);
  return { ok: true, id: input.staffId };
}
