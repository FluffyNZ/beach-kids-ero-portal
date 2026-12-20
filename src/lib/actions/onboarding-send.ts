"use server";

import { canManageSignInCodes } from "@/lib/data/sign-in-codes";
import { SETTLING_UPDATE_TEMPLATE_KEY } from "@/lib/email-design/presets";
import { visitsFingerprint } from "@/lib/settling/plan";
import { randomUUID } from "crypto";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isManagementLogin } from "@/lib/data/profiles";
import { loadWelcome, type WelcomePhotoPaths } from "@/lib/data/onboarding";
import { designProblems, designToText } from "@/lib/email-design/render";
import { buildFamilyEmail } from "@/lib/email/family-email";
import { getResendClient } from "@/lib/email/resend-client";
import { getAuthorisedTestAddresses } from "@/lib/email/test-addresses";
import { explainTestSendError, normaliseAddress } from "@/lib/email/test-email";
import { deliverWelcomeCopy } from "@/lib/onboarding/deliver";
import {
  PIN_HIDDEN,
  copyFingerprint,
  effectiveSectionsOff,
  firstName,
  listNames,
  pinOk,
  recipientOptions,
  savedWelcomeCopy,
  visitsFor,
  codePersonFor,
  sectionsOf,
  teamFor,
  welcomeChecks,
  type ChildDetails,
  type Recipient,
  type Teacher,
} from "@/lib/onboarding/welcome";

// Welcome emails, stage 2: test, approve and send. Management logins only.
// Every copy is rebuilt here from the records as they are right now, and
// checked again, before anything goes. A personal sign-in code arrives in
// this request, is used for one person's copy and is gone when the request
// ends: it is never saved, logged or put in a message this returns.

const CHILD_PHOTOS = process.env.NEXT_PUBLIC_CHILD_PHOTOS_BUCKET || "child-photos";
const STAFF_PHOTOS = process.env.NEXT_PUBLIC_STAFF_PHOTOS_BUCKET || "staff-photos";
const IMAGES_BUCKET = "email-images";
const NOT_AUTHORISED = "This needs a manager or admin login.";
const NEEDS_0143 = "Sending welcome emails needs the latest database update (0143).";
const STUCK_MINUTES = 10;

const MESSAGES: Record<string, string> = {
  onboarding_not_authorised: NOT_AUTHORISED,
  onboarding_not_found: "That welcome email couldn't be found.",
  onboarding_changed_elsewhere: "This draft was changed somewhere else. Reload the page, check the preview and send again.",
  onboarding_not_sendable: "This welcome has already been sent or cancelled.",
  onboarding_bad_recipient: "The sign-in code's recipient isn't one of this welcome's recipients.",
  onboarding_still_sending: "A copy is still being sent. Wait a minute and try again.",
  onboarding_nothing_sent: "Nothing has been sent yet, so there's nothing to finish.",
  onboarding_bad_step: "That email isn't available yet. Updated settling visits emails need the latest database update (0147).",
};
function friendly(message: string | undefined): string {
  const code = Object.keys(MESSAGES).find((k) => (message ?? "").includes(k));
  if (code) return MESSAGES[code];
  if (/begin_send|family_onboarding_finish|family_onboarding_close|approved_at|schema cache|does not exist/i.test(message ?? "")) return NEEDS_0143;
  return `Couldn't do that: ${message ?? "unknown error"}`;
}
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type WelcomeCopyResult = { key: string; name: string; email: string; ok: boolean; error?: string };
export type WelcomeSendResult =
  | { ok: true; status: string; results: WelcomeCopyResult[] }
  /** `changed`: the records moved on since the preview, so nothing was sent. */
  | { ok: false; error: string; changed?: boolean };

export type WelcomeSendInput = {
  emailId: string;
  /** The draft version being approved (not needed when trying failed copies again). */
  version: number | null;
  /** The fingerprint of each person's copy as shown on screen (code hidden), by recipient key. Needed for every send, first or again. */
  fingerprints: Record<string, string>;
  /** The code and whose copy it goes in. Used once, never stored. */
  pin: { recipientKey: string; code?: string; /** Use the code on file for this person (0145, admin logins): read here, at sending, never sent to the page. */ stored?: boolean } | null;
  /** Trying again: just these recipients. */
  only?: string[];
  /** Trying again for the person whose copy had a code: send it without one. */
  withoutCode?: boolean;
};

/**
 * Email-ready copies of the photos this welcome shows (staff ticked to appear).
 * A photo the preview couldn't show either (no file behind the record) is
 * simply left as initials, as it was on screen. A photo the preview DID show
 * but that can't be copied counts as `missing`, and the send stops.
 */
async function copyPhotos(db: any, emailId: string, paths: WelcomePhotoPaths, children: ChildDetails[], teachers: Teacher[]) {
  const made = new Map<string, string | null>();
  let missing = 0;
  const copy = async (bucket: string, path: string | null | undefined): Promise<string | null> => {
    if (!path) return null;
    const key = `${bucket}:${path}`;
    if (made.has(key)) return made.get(key)!;
    let url: string | null = null;
    // The same test the preview uses to decide whether there's a photo to show.
    let there = false;
    try {
      const { data: link } = await db.storage.from(bucket).createSignedUrl(path, 60);
      there = typeof link?.signedUrl === "string" && /^https:\/\//.test(link.signedUrl);
    } catch {
      there = false;
    }
    if (!there) { made.set(key, null); return null; }
    try {
      const { data: file, error } = await db.storage.from(bucket).download(path);
      if (!error && file) {
        const type = String((file as Blob).type || "image/jpeg").toLowerCase();
        const ext = type === "image/png" ? "png" : type === "image/webp" ? "webp" : "jpg";
        const to = `welcome/${emailId}/${randomUUID()}.${ext}`;
        const up = await db.storage.from(IMAGES_BUCKET).upload(to, await (file as Blob).arrayBuffer(), { contentType: type.startsWith("image/") ? type : "image/jpeg", upsert: false });
        if (!up.error) url = db.storage.from(IMAGES_BUCKET).getPublicUrl(to).data?.publicUrl ?? null;
      }
    } catch {
      url = null;
    }
    if (!url || !/^https:\/\//.test(url)) { url = null; missing++; }
    made.set(key, url);
    return url;
  };
  const kids: ChildDetails[] = [];
  for (const c of children) kids.push({ ...c, photo: await copy(CHILD_PHOTOS, paths.children[c.id]) });
  const staff: Teacher[] = [];
  for (const t of teachers) staff.push({ ...t, photo: t.shown ? await copy(STAFF_PHOTOS, paths.teachers[t.id]) : null });
  return { children: kids, teachers: staff, missing };
}

/**
 * Approves the saved draft and sends each person their own copy, now. With
 * `only`, tries failed copies again. Nothing is sent unless every check
 * passes and each copy matches what was previewed.
 */
export async function sendWelcome(input: WelcomeSendInput): Promise<WelcomeSendResult> {
  if (!(await isManagementLogin())) return { ok: false, error: NOT_AUTHORISED };
  const db = createClient() as any;
  const { data: auth } = await db.auth.getUser();
  const userId: string | null = auth?.user?.id ?? null;
  const { data, photoPaths } = await loadWelcome({ emailId: input.emailId }, { photos: "none" });
  if (data.state === "not_authorised") return { ok: false, error: NOT_AUTHORISED };
  if (data.state !== "ready") return { ok: false, error: data.state === "error" ? data.message : MESSAGES.onboarding_not_found };
  if (!data.sendReady) return { ok: false, error: NEEDS_0143 };
  const e = data.emails.find((x) => x.id === input.emailId && (x.step === "enrolment_confirmed" || x.step === "settling_update"));
  if (!e) return { ok: false, error: MESSAGES.onboarding_not_found };
  // An updated settling visits email never carries a sign-in code (0147).
  if (e.step === "settling_update" && input.pin) return { ok: false, error: "An updated visits email doesn't include a sign-in code. Nothing was sent." };
  if (e.status !== "draft" && e.status !== "approved") return { ok: false, error: MESSAGES.onboarding_not_sendable };
  const retry = e.status === "approved";
  if (!retry && e.version !== input.version) return { ok: false, error: MESSAGES.onboarding_changed_elsewhere, changed: true };

  // Children: still on this family account, still current.
  const chosen = e.childIds.map((id) => data.details[id]).filter(Boolean);
  const gone = e.childIds.filter((id) => data.children.find((c) => c.id === id)?.status !== "active");
  if (chosen.length !== e.childIds.length || gone.length) return { ok: false, error: "A child in this welcome is no longer a current enrolment on this family account. Open the draft and check the children.", changed: true };

  // Recipients: worked out again from contacts, restrictions and the family account.
  const options = recipientOptions({ selected: e.childIds, contacts: data.contacts, billPayer: { name: data.family.name, email: data.family.email } });
  const recipients: Recipient[] = [];
  for (const saved of e.recipients) {
    const now = options.find((o) => o.key === saved.key && !o.blocked);
    if (!now) return { ok: false, error: `${firstName(saved.name)} can no longer be sent this welcome (their contact details or access have changed). Nothing was sent.`, changed: true };
    if (retry && now.childIds.join() !== (saved.childIds ?? []).join()) return { ok: false, error: `Which children ${firstName(saved.name)} may hear about has changed since this was approved. Nothing was sent.`, changed: true };
    recipients.push(now);
  }
  const done = new Set(e.copies.filter((c) => c.status === "sent" || c.status === "sending").map((c) => c.email.trim().toLowerCase()));
  let targets = recipients.filter((r) => !done.has(r.key));
  if (input.only?.length) targets = targets.filter((r) => input.only!.includes(r.key));
  if (!targets.length) return { ok: false, error: "Everyone has already been sent their copy." };

  // The sign-in code: one adult, on the pick-up list, their own address. Checked here whatever the page said.
  let pin: { key: string; code: string } | null = null;
  if (input.pin?.stored) {
    // The code on file: only an admin login, only for the one person this address belongs to, read now and used once.
    if (!(await canManageSignInCodes())) return { ok: false, error: "Only admin logins can use sign-in codes on file. Nothing was sent." };
    const person = codePersonFor(input.pin.recipientKey, e.childIds, data.contacts);
    if (!person) return { ok: false, error: "That address isn't one person's own (it's shared, restricted or not linked), so no code can go in it. Nothing was sent.", changed: true };
    const rev = await db.rpc("sign_in_code_reveal", { p_person: person, p_purpose: "Welcome email" });
    if (rev.error || !pinOk(String(rev.data ?? ""))) return { ok: false, error: "There's no current sign-in code on file for that person any more. Nothing was sent.", changed: true };
    input = { ...input, pin: { recipientKey: input.pin.recipientKey, code: String(rev.data) } };
  }
  if (input.pin) {
    const r = recipients.find((x) => x.key === input.pin!.recipientKey);
    if (!pinOk(String(input.pin.code ?? ""))) return { ok: false, error: "The sign-in code needs to be 4 digits. Nothing was sent." };
    if (!r) return { ok: false, error: MESSAGES.onboarding_bad_recipient };
    if (r.pinBlocked) return { ok: false, error: `A sign-in code can't go to ${firstName(r.name)}. ${r.pinBlocked} Nothing was sent.` };
    if (retry && e.codeRecipient !== r.key) return { ok: false, error: MESSAGES.onboarding_bad_recipient };
    if (!targets.some((t) => t.key === r.key)) return { ok: false, error: `${firstName(r.name)} has already been sent their copy.` };
    pin = { key: r.key, code: String(input.pin.code) };
  }
  if (retry && e.codeRecipient && targets.some((t) => t.key === e.codeRecipient) && !pin && !input.withoutCode) {
    const who = recipients.find((r) => r.key === e.codeRecipient);
    return { ok: false, error: `${who ? firstName(who.name) : "One person"}'s copy included a sign-in code, which isn't kept. Type it again, or choose to send their copy without it.` };
  }

  const sections = sectionsOf(data.template);
  const offSet = new Set(effectiveSectionsOff(e.sectionsOff, e.options.layout, sections));
  const first = e.options.first ?? {};
  const build = (r: Recipient, kids: ChildDetails[], teachers: Teacher[], shown: string | null) => savedWelcomeCopy(data, e, r, kids, teachers, shown);
  const hiddenFor = (r: Recipient, kids = chosen, teachers = data.teachers) => build(r, kids, teachers, pin?.key === r.key ? PIN_HIDDEN : null);

  const previews = targets.map((r) => ({ r, copy: hiddenFor(r) }));
  const checks = welcomeChecks({
    today: data.today, children: chosen, recipients, includeFees: e.includeFees, visits: visitsFor(chosen.map((c) => c.id), e.visits, data.settling), first, cardShow: e.options.cards ?? {}, teachers: data.teachers, team: data.team, billing: data.billing, familyId: data.family.id,
    feesSectionOff: sections.some((s) => s.hasFees && offSet.has(s.id)), teachersSectionOff: e.step === "settling_update" || sections.some((s) => s.hasTeachers && offSet.has(s.id)), signInSectionOff: e.step === "settling_update" || sections.some((s) => s.hasSignIn && offSet.has(s.id)),
    pin: pin ? { on: true, recipientKey: pin.key, code: pin.code, confirmed: true } : null,
    missing: Array.from(new Set(previews.flatMap((p) => p.copy.missing))),
  }).filter((c) => c.blocking);
  if (checks.length) return { ok: false, error: `Nothing was sent. ${checks.slice(0, 3).map((c) => c.text).join(" ")}`, changed: true };
  for (const p of previews) {
    const problems = designProblems(p.copy.design);
    if (problems.length) return { ok: false, error: `Nothing was sent. ${problems[0]}` };
    // What goes out must be what was looked at: a first send and a second try alike.
    if (input.fingerprints?.[p.r.key] !== copyFingerprint(p.copy, p.r.email))
      return { ok: false, error: "Something on this family's records changed since the preview was made, so nothing was sent. Check the preview and send again.", changed: true };
  }

  // Email-ready copies of the team photos the preview showed. If one can't be made, nothing goes: the email would look different from the preview.
  const photos = await copyPhotos(db, e.id, photoPaths, chosen, data.teachers.filter((t) => chosen.some((c) => c.room?.id === t.roomId && teamFor(t.roomId, data.teachers, data.team).shown.some((s) => s.id === t.id))));
  if (photos.missing) return { ok: false, error: `${photos.missing === 1 ? "A photo" : `${photos.missing} photos`} in this welcome couldn't be made ready for email, so nothing was sent. Try again in a minute.` };
  const teachers = data.teachers.map((t) => photos.teachers.find((x) => x.id === t.id) ?? { ...t, photo: null });

  // Approved exactly as saved. From here a second click can't send anyone a second copy.
  const begun = await db.rpc("family_onboarding_begin_send", { p_id: e.id, p_expected_version: retry ? null : input.version, p_code_recipient: pin?.key ?? null });
  if (begun.error) return { ok: false, error: friendly(begun.error.message), changed: /changed_elsewhere/.test(begun.error.message ?? "") };

  const results: WelcomeCopyResult[] = [];
  for (const [i, r] of targets.entries()) {
    const stored = hiddenFor(r, photos.children, teachers);
    const mine = chosen.filter((c) => r.childIds.includes(c.id));
    const delivery = await deliverWelcomeCopy(db, {
      onboardingId: e.id, familyId: data.family.id, childId: mine.length === 1 ? mine[0].id : null, userId, recipient: { name: r.name, email: r.email },
      stored: { subject: stored.subject, previewText: stored.previewText, design: stored.design },
      ...(pin?.key === r.key ? { liveDesign: build(r, photos.children, teachers, pin.code).design } : {}),
      ...(e.step === "settling_update" ? { templateKey: SETTLING_UPDATE_TEMPLATE_KEY } : {}),
    });
    results.push({ key: r.key, name: r.name, email: r.email, ok: delivery.ok, ...(delivery.ok ? {} : { error: delivery.error }) });
    if (i < targets.length - 1) await pause(400);
  }

  const finished = await db.rpc("family_onboarding_finish", { p_id: e.id });
  // Note on each Settling-in Plan what this welcome showed, so a later change to the visits is flagged (0146).
  // Only for children whose visits were in a copy that went. A failure here never affects the email.
  if (results.some((x) => x.ok)) {
    for (const c of chosen) {
      const plan = data.plans[c.id];
      const show = e.options.cards?.[c.id];
      if (!plan || !plan.visits.length || show?.visits === false) continue;
      if (!targets.some((r, n) => results[n]?.ok && r.childIds.includes(c.id))) continue;
      await db.rpc("settling_plan_mark_sent", { p_child: c.id, p_fingerprint: visitsFingerprint(plan.visits, plan.free), p_email: e.id }).then(() => null, () => null);
    }
  }
  revalidatePath("/children/welcome");
  revalidatePath(`/finances/clients/${data.family.id}`);
  for (const id of e.childIds) revalidatePath(`/children/${id}`);
  return { ok: true, status: finished.error ? "approved" : String(finished.data ?? "approved"), results };
}

/**
 * Sends one person's copy of the saved draft to ONE authorised test address
 * (an Earlydesk account address), marked [Test]. A sign-in code is never in a
 * test: where one would be, the test shows dots. Nothing is saved or approved.
 */
export async function sendWelcomeTest(input: { emailId: string; to: string; recipientKey: string; maskedCode: boolean; /** What the preview on screen showed (code hidden). When given, the test only goes if it is exactly that. */ fingerprint?: string }): Promise<{ ok: true; to: string } | { ok: false; error: string }> {
  if (!(await isManagementLogin())) return { ok: false, error: NOT_AUTHORISED };
  const to = normaliseAddress(input.to);
  const allowed = await getAuthorisedTestAddresses();
  if (!allowed.includes(to)) return { ok: false, error: `${input.to || "That address"} isn't an authorised test address. Choose one from the list.` };
  const { data } = await loadWelcome({ emailId: input.emailId }, { photos: "links", linkSeconds: 60 * 60 * 24 });
  if (data.state !== "ready") return { ok: false, error: data.state === "error" ? data.message : MESSAGES.onboarding_not_found };
  const e = data.emails.find((x) => x.id === input.emailId);
  if (!e || e.status !== "draft") return { ok: false, error: "Save the draft first, then send a test." };
  const chosen = e.childIds.map((id) => data.details[id]).filter(Boolean);
  const r = recipientOptions({ selected: e.childIds, contacts: data.contacts, billPayer: { name: data.family.name, email: data.family.email } }).find((o) => o.key === input.recipientKey && !o.blocked && e.recipients.some((s) => s.key === o.key));
  if (!r) return { ok: false, error: "Choose whose copy to test." };
  // A test must never reach the family: only your own or another account address.
  if (to === r.key) return { ok: false, error: "A test can't go to the family's own address." };
  const copy = savedWelcomeCopy(data, e, r, chosen, data.teachers, input.maskedCode && !r.pinBlocked ? PIN_HIDDEN : null);
  if (copy.missing.length) return { ok: false, error: `Not on file, so the test wasn't sent: ${listNames(copy.missing.map((m) => m.replace(/_/g, " ")))}.` };
  // The test is built here from the saved draft and the records as they are right now. If that isn't
  // what the page was showing, say so rather than send something different from the preview.
  if (input.fingerprint && input.fingerprint !== copyFingerprint(copy, r.email)) {
    return { ok: false, error: `No test was sent: ${firstName(r.name)}'s email would no longer match the preview on your screen, because something in the records or settings changed after this page was opened. Reload the page, check the preview, then send the test again.` };
  }
  let message;
  try {
    message = await buildFamilyEmail({ subject: `[Test] ${copy.subject}`, body: designToText(copy.design), attachments: [], design: copy.design, previewText: copy.previewText });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Couldn't prepare the test email." };
  }
  try {
    const { data: sent, error } = await getResendClient().emails.send({ ...message, to: [to], tags: [{ name: "earlydesk_test", value: "true" }] } as any);
    if (error) return { ok: false, error: explainTestSendError(error.message ?? String(error), message.from, to) };
    if (!sent?.id) return { ok: false, error: `The sending service didn't confirm the test to ${to}. Nothing was sent to the family.` };
    return { ok: true, to };
  } catch (err) {
    return { ok: false, error: explainTestSendError(err instanceof Error ? err.message : String(err), message.from, to) };
  }
}

/** A copy that started sending and never finished (the page was closed, or the service didn't answer): marked not sent, so it can be tried again. */
export async function markWelcomeCopyNotSent(input: { emailId: string; messageId: string }): Promise<{ ok: true; status: string } | { ok: false; error: string }> {
  if (!(await isManagementLogin())) return { ok: false, error: NOT_AUTHORISED };
  const db = createClient() as any;
  const before = new Date(Date.now() - STUCK_MINUTES * 60 * 1000).toISOString();
  const { data, error } = await db
    .from("email_messages")
    .update({ status: "failed", error_message: "It didn't finish sending. Check with the family before trying again, in case it arrived." })
    .eq("id", input.messageId).eq("onboarding_email_id", input.emailId).eq("status", "sending").lt("send_claimed_at", before)
    .select("id");
  if (error) return { ok: false, error: friendly(error.message) };
  if (!((data ?? []) as any[]).length) return { ok: false, error: `That copy is still being sent. Give it ${STUCK_MINUTES} minutes.` };
  const finished = await db.rpc("family_onboarding_finish", { p_id: input.emailId });
  revalidatePath("/children/welcome");
  return { ok: true, status: finished.error ? "approved" : String(finished.data) };
}

/** Finish a partly sent welcome without the copies that failed. */
export async function finishWelcomeWithoutFailed(emailId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!(await isManagementLogin())) return { ok: false, error: NOT_AUTHORISED };
  const { error } = await (createClient() as any).rpc("family_onboarding_close", { p_id: emailId });
  if (error) return { ok: false, error: friendly(error.message) };
  revalidatePath("/children/welcome");
  return { ok: true };
}
