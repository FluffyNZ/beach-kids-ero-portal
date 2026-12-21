import "server-only";
// The scheduler for family welcomes (0154). Called every minute, with
// nobody signed in, when a scheduled welcome is due.
//
// For each due welcome:
//   1. Claim it (one run only; a cancel or change of time that got there
//      first wins, and then there's nothing to claim).
//   2. Build every adult's copy again from the records as they are now, on
//      today's date, with every check a send now gets. If anything fails, or
//      any copy would read differently from what was approved, nothing goes:
//      it's held back to a draft with the reason, for fresh approval.
//      Never a different recipient, never different wording.
//   3. Before each copy: check that adult's copy again. Then deliver it
//      through the same one-copy-per-adult record as a send now (0143), with
//      a delivery key tied to that record, so a retry or a second run can't
//      deliver twice. A copy whose outcome is unknown is left "sending" for
//      checking, never counted as failed or sent.
//   4. Work out the outcome (all sent, some, or none).

import { loadWelcome } from "@/lib/data/onboarding";
import { SETTLING_UPDATE_TEMPLATE_KEY, WELCOME_TEMPLATE_KEY } from "@/lib/email-design/presets";
import { nzParts } from "@/lib/nz-time";
import { deliverWelcomeCopy } from "@/lib/onboarding/deliver";
import { copyPhotos } from "@/lib/onboarding/photos";
import { buildWelcomeCopies, changedSinceApproval } from "@/lib/onboarding/scheduled";
import { firstName, savedWelcomeCopy, teamFor } from "@/lib/onboarding/welcome";

export type WelcomeReleaseRun = { due: number; sent: string[]; held: Array<{ id: string; reason: string }>; partial: string[] };

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const BATCH = 10;

export async function releaseScheduledWelcomes(db: any, now: Date = new Date()): Promise<WelcomeReleaseRun> {
  const run: WelcomeReleaseRun = { due: 0, sent: [], held: [], partial: [] };
  const { data: due, error } = await db.from("family_onboarding_emails").select("id, scheduled_for").eq("status", "scheduled").lte("scheduled_for", now.toISOString()).order("scheduled_for", { ascending: true }).limit(BATCH);
  if (error) {
    // Before 0154 there's nothing to release.
    if (/scheduled_for|does not exist|schema cache/i.test(error.message ?? "")) return run;
    throw new Error(`Couldn't read scheduled welcomes: ${error.message}`);
  }
  run.due = (due ?? []).length;
  for (const d of (due ?? []) as Array<{ id: string; scheduled_for: string }>) {
    const claim = await db.rpc("family_onboarding_release_claim", { p_id: d.id });
    if (claim.error || !claim.data) continue;
    const approved = (claim.data.fingerprints ?? {}) as Record<string, string>;
    const by: string | null = claim.data.scheduled_by ?? null;
    const today = nzParts(now).date;
    const late = nzParts(claim.data.scheduled_for).date !== today;
    const hold = async (reason: string) => {
      await db.rpc("family_onboarding_release_hold", { p_id: d.id, p_reason: reason });
      run.held.push({ id: d.id, reason });
    };

    let loaded;
    try {
      loaded = await loadWelcome({ emailId: d.id }, { photos: "none", today, system: { db } });
    } catch {
      await hold("Held at the scheduled time: the family's records couldn't be checked. Review it and approve again.");
      continue;
    }
    const { data, photoPaths } = loaded;
    if (data.state !== "ready") {
      await hold("Held at the scheduled time: the family's records couldn't be checked. Review it and approve again.");
      continue;
    }
    const built = buildWelcomeCopies(data, d.id, { statuses: ["approved"] });
    if (!built.ok) {
      await hold(`Held at the scheduled time: ${built.reason} Review it and approve again.`);
      continue;
    }
    const diff = changedSinceApproval(built.copies, approved);
    if (diff) {
      await hold(late ? `Held: it couldn't go on its day, and on ${today} ${diff.charAt(0).toLowerCase()}${diff.slice(1)}` : `Held at the scheduled time: ${diff}`);
      continue;
    }
    // Email-ready copies of the team photos the approved preview showed. If one can't be made, it would look different: held.
    const shown = data.teachers.filter((t) => built.chosen.some((c) => c.room?.id === t.roomId && teamFor(t.roomId, data.teachers, data.team).shown.some((s) => s.id === t.id)));
    const photos = await copyPhotos(db, d.id, photoPaths, built.chosen, shown);
    if (photos.missing) {
      await hold("Held at the scheduled time: a team photo couldn't be made ready for email. Approve it again in a few minutes.");
      continue;
    }
    const teachers = data.teachers.map((t) => photos.teachers.find((x) => x.id === t.id) ?? { ...t, photo: null });

    let sentAny = false;
    for (const [i, c] of built.copies.entries()) {
      if (i > 0) {
        // This adult's copy, checked again right before it goes.
        const again = await loadWelcome({ emailId: d.id }, { photos: "none", today, system: { db } }).catch(() => null);
        const re = again && again.data.state === "ready" ? buildWelcomeCopies(again.data, d.id, { statuses: ["approved"] }) : null;
        const mine = re && re.ok ? re.copies.find((x) => x.r.key === c.r.key) : null;
        if (!mine || mine.fingerprint !== approved[c.r.key.trim().toLowerCase()]) {
          // Recorded as not sent (never delivered), so it shows for review and can be tried again after checking.
          const { data: rec } = await db.from("email_messages").insert({ template_key: WELCOME_TEMPLATE_KEY, bill_payer_id: data.family.id, recipient_name: c.r.name, recipient_email: c.r.email, subject: c.copy.subject, body: "", status: "sending", onboarding_email_id: d.id, created_by: by, send_claimed_at: now.toISOString() }).select("id").single();
          if (rec?.id) await db.from("email_messages").update({ status: "failed", error_message: `Held: ${firstName(c.r.name)}'s details changed just before it was due. Review this copy before trying again.` }).eq("id", rec.id);
          continue;
        }
      }
      const stored = savedWelcomeCopy(data, built.e, c.r, photos.children, teachers, null);
      const mine = built.chosen.filter((k) => c.r.childIds.includes(k.id));
      const delivery = await deliverWelcomeCopy(db, {
        onboardingId: d.id, familyId: data.family.id, childId: mine.length === 1 ? mine[0].id : null, userId: by, recipient: { name: c.r.name, email: c.r.email },
        stored: { subject: stored.subject, previewText: stored.previewText, design: stored.design },
        ...(built.e.step === "settling_update" ? { templateKey: SETTLING_UPDATE_TEMPLATE_KEY } : {}),
      });
      if (delivery.ok) sentAny = true;
      if (i < built.copies.length - 1) await pause(400);
    }
    const finished = await db.rpc("family_onboarding_release_finish", { p_id: d.id });
    const status = finished.error ? "approved" : String(finished.data ?? "approved");
    if (status === "sent") run.sent.push(d.id);
    else if (sentAny) run.partial.push(d.id);
    else run.held.push({ id: d.id, reason: "Not sent at the scheduled time." });
  }
  return run;
}
