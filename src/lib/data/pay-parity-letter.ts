import "server-only";
// Pay parity step letters (stage 4, 0122): one per recorded step change,
// made when its confirmation email is first prepared and kept with the
// teacher's pay parity record (admin only). The PDF is stored in the
// database table itself, so it's covered by the same admin-only rule.

import { createClient } from "@/lib/supabase/server";
import { getPayParityView } from "@/lib/data/pay-parity";
import { senderValues } from "@/lib/data/pay-parity-email";
import { getBillingSettings } from "@/lib/invoices/billing-settings";
import { toBase64 } from "@/lib/invoices/pdf";
import { sha256Hex } from "@/lib/payroll/leave-csv";
import { buildLetterPdf, letterFileName, type LetterInput } from "@/lib/pay-parity/letter-pdf";
import { FUNDING_LEVEL_LABEL, rateOn } from "@/lib/pay-parity/scales";
import { nzTodayDateString } from "@/lib/utils";

type Client = ReturnType<typeof createClient>;

export type StoredLetter = { id: string; fileName: string; size: number; approvedAt: string | null; sentAt: string | null; sentTo: string | null; stepChangeId: string; createdAt: string };

/** The attachment reference an email carries for a letter (resolved by the
 * sender from this table, never from file storage). */
export const letterAttachmentPath = (id: string) => `pay-parity-letter:${id}`;
export const letterIdFromPath = (path: string) => (/^pay-parity-letter:([0-9a-f-]{36})$/i.exec(path)?.[1] ?? null);

export async function letterInput(staffId: string, stepChangeId: string, client?: Client): Promise<LetterInput | null> {
  const supabase = client ?? createClient();
  const view = await getPayParityView(supabase);
  const t = view.teachers.find((x) => x.staffId === staffId);
  const c = t?.stepChanges.find((x) => x.id === stepChangeId);
  if (!t || !c) return null;
  const [settings, sender] = await Promise.all([getBillingSettings(supabase).catch(() => null), senderValues(supabase)]);
  const min = rateOn(view.rates, view.settings.fundingLevel, c.toStep, c.effectiveFrom);
  return {
    centreName: settings?.centreName ?? "Beach Kids Waihi",
    centreAddress: settings?.address ?? null,
    date: nzTodayDateString(),
    teacherName: t.name,
    scaleLabel: FUNDING_LEVEL_LABEL[view.settings.fundingLevel],
    fromStep: c.fromStep,
    toStep: c.toStep,
    eligibleFrom: c.eligibleFrom,
    effectiveFrom: c.effectiveFrom,
    agreementNote: c.agreementNote,
    hoursPerStep: view.settings.hoursPerStep,
    hoursReachedPeriodEnd: c.reachedPeriodEnd,
    standardsConfirmedOn: c.standardsConfirmedOn,
    newStepMinimum: min ? { hourly: min.hourly, annual: min.annual } : null,
    currentRate: t.payRate,
    topStep: c.toStep >= t.maxStep,
    signatory: { name: sender.sender_name ?? "Centre management", role: sender.sender_role ?? "Centre management" },
  };
}

/** The letter for a step change: made once, then kept as it is. */
export async function ensureStepLetter(staffId: string, stepChangeId: string, client?: Client): Promise<{ ok: true; letter: StoredLetter } | { ok: false; error: string }> {
  const supabase = client ?? createClient();
  const existing = await (supabase.from("pay_parity_letters") as any).select("id, file_name, pdf_base64, approved_at, sent_at, sent_to, step_change_id, created_at").eq("step_change_id", stepChangeId).maybeSingle();
  if (existing.error) return { ok: false, error: "Step letters need the latest database update (migration 0122) to be run in Supabase first." };
  const toStored = (r: any): StoredLetter => ({ id: r.id, fileName: r.file_name, size: Math.floor((String(r.pdf_base64 ?? "").length * 3) / 4), approvedAt: r.approved_at ?? null, sentAt: r.sent_at ?? null, sentTo: r.sent_to ?? null, stepChangeId: r.step_change_id, createdAt: r.created_at });
  if (existing.data) return { ok: true, letter: toStored(existing.data) };
  const input = await letterInput(staffId, stepChangeId, supabase);
  if (!input) return { ok: false, error: "That step change couldn't be found." };
  const pdf = buildLetterPdf(input);
  const b64 = toBase64(pdf);
  const { data: auth } = await supabase.auth.getUser();
  const { data, error } = await (supabase.from("pay_parity_letters") as any)
    .insert({ staff_id: staffId, step_change_id: stepChangeId, file_name: letterFileName(input.teacherName, input.toStep), pdf_base64: b64, sha256: sha256Hex(b64), created_by: auth?.user?.id ?? null })
    .select("id, file_name, pdf_base64, approved_at, sent_at, sent_to, step_change_id, created_at")
    .single();
  if (error || !data) return { ok: false, error: `Couldn't make the letter: ${error?.message ?? "unknown error"}` };
  return { ok: true, letter: toStored(data) };
}

/** Makes an unsent letter again from the teacher's record as it is now
 * (and the signed-in sender's name and role), keeping the same letter. Any
 * approval of the letter is cleared. A letter that has been sent is never
 * changed. */
export async function remakeStepLetter(letterId: string, client?: Client): Promise<{ ok: true; letter: StoredLetter } | { ok: false; error: string }> {
  const supabase = client ?? createClient();
  const { data: row } = await (supabase.from("pay_parity_letters") as any).select("id, staff_id, step_change_id, sent_at").eq("id", letterId).maybeSingle();
  if (!row) return { ok: false, error: "That letter couldn't be found." };
  if (row.sent_at) return { ok: false, error: "This letter has already been sent, so it's kept exactly as it went." };
  const input = await letterInput(row.staff_id, row.step_change_id, supabase);
  if (!input) return { ok: false, error: "That step change couldn't be found." };
  const b64 = toBase64(buildLetterPdf(input));
  const { data, error } = await (supabase.from("pay_parity_letters") as any)
    .update({ file_name: letterFileName(input.teacherName, input.toStep), pdf_base64: b64, sha256: sha256Hex(b64), approved_at: null, approved_by: null })
    .eq("id", letterId)
    .is("sent_at", null)
    .select("id, file_name, pdf_base64, approved_at, sent_at, sent_to, step_change_id, created_at");
  const saved = (data ?? [])[0];
  if (error || !saved) return { ok: false, error: `Couldn't remake the letter: ${error?.message ?? "it may have just been sent"}` };
  return { ok: true, letter: { id: saved.id, fileName: saved.file_name, size: Math.floor((String(saved.pdf_base64 ?? "").length * 3) / 4), approvedAt: null, sentAt: null, sentTo: null, stepChangeId: saved.step_change_id, createdAt: saved.created_at } };
}

/** A teacher's letters, newest first (no file contents). */
export async function getStaffLetters(staffId: string, client?: Client): Promise<StoredLetter[]> {
  const { data, error } = await ((client ?? createClient()).from("pay_parity_letters") as any)
    .select("id, file_name, approved_at, sent_at, sent_to, step_change_id, created_at")
    .eq("staff_id", staffId)
    .order("created_at", { ascending: false });
  if (error) return [];
  return ((data ?? []) as any[]).map((r) => ({ id: r.id, fileName: r.file_name, size: 0, approvedAt: r.approved_at ?? null, sentAt: r.sent_at ?? null, sentTo: r.sent_to ?? null, stepChangeId: r.step_change_id, createdAt: r.created_at }));
}

/** The PDF bytes of one letter (admin only, by the database rule). */
export async function getLetterPdf(id: string, client?: Client): Promise<{ fileName: string; bytes: Buffer } | null> {
  const { data } = await ((client ?? createClient()).from("pay_parity_letters") as any).select("file_name, pdf_base64").eq("id", id).maybeSingle();
  if (!data) return null;
  return { fileName: data.file_name, bytes: Buffer.from(String(data.pdf_base64), "base64") };
}
