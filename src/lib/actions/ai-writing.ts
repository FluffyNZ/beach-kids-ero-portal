"use server";

// AI writing (0112): Settings → AI writing. An admin switches it on, sets
// the model, the monthly cap, the writing style and the centre knowledge.
// Managers and admins keep staff sign-offs and can try it on a fictional
// email. Nothing here sends an email or touches a family's record.

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile, managementOnly } from "@/lib/data/profiles";
import { getAiWritingSettings } from "@/lib/data/ai-writing";
import { knowledgeWarnings, LIMITS, normalizeAiSettings, type AiWritingSettings } from "@/lib/ai/writing-rules";
import { writeEmailDraft, type WriteResult } from "@/lib/ai/writing";
import { AI_SAMPLES } from "@/lib/ai/samples";

type Result = { ok: true; warnings?: string[] } | { ok: false; error: string };

const NOT_READY = "AI writing needs the latest database update (migration 0112) to be run in Supabase first.";
const ADMIN_ONLY = "Only an admin login can change AI writing settings.";
const notReady = (m: string) => /ai_writing_settings|email_signatures|ai_usage|does not exist/i.test(m);

export type AiSettingsInput = Omit<AiWritingSettings, "ready" | "updatedAt">;

export async function saveAiWritingSettings(input: AiSettingsInput): Promise<Result> {
  const refused = await managementOnly();
  if (refused) return { ok: false, error: refused };
  const me = await getCurrentProfile();
  if (me?.role !== "admin") return { ok: false, error: ADMIN_ONLY };
  const current = await getAiWritingSettings();
  if (!current.ready) return { ok: false, error: NOT_READY };
  const cap = Number(input.monthlyCapUsd);
  if (!Number.isFinite(cap) || cap < 0) return { ok: false, error: "Enter the monthly limit in US dollars, for example 20." };
  if (cap > 500) return { ok: false, error: "The monthly limit can be up to US$500." };
  const s = normalizeAiSettings(input as any);
  if (!s.signOff.trim()) return { ok: false, error: "Add the centre's sign-off (for example “Ngā mihi nui, The Beach Kids team”)." };
  const { error } = await (createClient().from("ai_writing_settings") as any).upsert({
    id: true,
    enabled: s.enabled,
    model: s.model,
    monthly_cap_usd: s.monthlyCapUsd,
    tone: s.tone,
    greeting: s.greeting,
    sign_off: s.signOff,
    length: s.length,
    use_te_reo: s.useTeReo,
    rules: s.rules,
    knowledge: s.knowledge,
    updated_at: new Date().toISOString(),
    updated_by: me.id,
  });
  if (error) return { ok: false, error: notReady(error.message) ? NOT_READY : `Couldn't save: ${error.message}` };
  revalidatePath("/settings");
  return { ok: true, warnings: knowledgeWarnings(s.knowledge) };
}

export async function saveEmailSignature(staffId: string, signature: string): Promise<Result> {
  const refused = await managementOnly();
  if (refused) return { ok: false, error: refused };
  const text = signature.replace(/\r\n/g, "\n").trim();
  if (text.length > LIMITS.signature) return { ok: false, error: `Keep the sign-off under ${LIMITS.signature} characters.` };
  const supabase = createClient();
  const me = await getCurrentProfile();
  const { error } = text
    ? await (supabase.from("email_signatures") as any).upsert({ staff_id: staffId, signature: text, updated_at: new Date().toISOString(), updated_by: me?.id ?? null }, { onConflict: "staff_id" })
    : await (supabase.from("email_signatures") as any).delete().eq("staff_id", staffId);
  if (error) return { ok: false, error: notReady(error.message) ? NOT_READY : `Couldn't save the sign-off: ${error.message}` };
  revalidatePath("/settings");
  return { ok: true };
}

/** Try AI writing on one of the fictional emails. Nothing is sent or saved
 * except the usage record (tokens and cost, no content). */
export async function tryAiWriting(input: { sampleKey: string; instructions: string; staffId: string | null; previous?: { subject: string; body: string } | null }): Promise<WriteResult> {
  const sample = AI_SAMPLES.find((s) => s.key === input.sampleKey);
  if (!sample) return { ok: false, reason: "error", error: "Choose one of the sample emails." };
  return writeEmailDraft({
    feature: "settings_test",
    task: input.previous ? "Improve the current draft reply to this (fictional) email as the staff member asks." : "Write a reply to this email to the centre.",
    instructions: input.instructions,
    untrusted: { label: "sample email", text: `From: ${sample.from}\n\n${sample.text}` },
    recipientFirstName: sample.firstName,
    staffId: input.staffId,
    previous: input.previous ?? null,
  });
}
