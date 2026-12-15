// Pay parity on Home (stage 4). Pure and client-safe. Works like a birthday
// reminder: a teacher nearing their next step shows under Coming up with
// Prepare email and View hours; once they've reached the hours it moves to
// Needs you as "Review step" (from the stage 3 alerts); after the step is
// recorded, Needs you offers the confirmation email and letter. Nothing
// here sends anything. Admin logins only (the caller checks).
import { firstName, hoursText, progressReadiness, weeksText, type ProgressInput } from "./email-values";

export const COMING_UP_WEEKS = 6;
/** With no forecast yet (a new teacher), show it once this close. */
export const NO_FORECAST_HOURS = 240;
/** A recorded step's confirmation is offered for this long. */
export const CONFIRM_DAYS = 90;

export type PpLinkState = { staffId: string; kind: "pay_parity_progress" | "pay_parity_step"; toStep: number; emailId: string; status: string | null; scheduledFor: string | null; sentAt: string | null };

export type PpHomeTeacher = ProgressInput & {
  staffId: string;
  stepChanges: Array<{ id: string; fromStep: number; toStep: number; effectiveFrom: string; recordedAt: string }>;
};

export type PpAction = { label: string; href: string };
export type PpComingUpItem = {
  key: string;
  staffId: string;
  title: string;
  detail: string;
  /** Prepare email / Continue draft / View scheduled / Check records (null once sent). */
  primary: PpAction | null;
  secondary: PpAction;
  state: "prepare" | "draft" | "scheduled" | "sent" | "check";
  note: string | null;
};
export type PpConfirmation = { id: string; staffId: string; title: string; context: string; action: PpAction; state: "prepare" | "draft" | "scheduled" };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const shortDate = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
};
const days = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
const view = (staffId: string): PpAction => ({ label: "View hours", href: `/staff/pay-parity?open=${staffId}` });

function emailAction(link: PpLinkState | undefined, prepareHref: string): { primary: PpAction | null; state: PpComingUpItem["state"]; status: string | null } {
  if (!link) return { primary: { label: "Prepare email", href: prepareHref }, state: "prepare", status: null };
  if (link.status === "sent" || link.status === "sending") return { primary: null, state: "sent", status: "Email sent" };
  const href = `/email/design?draftId=${link.emailId}`;
  if (link.scheduledFor) return { primary: { label: "View scheduled", href }, state: "scheduled", status: "Email scheduled" };
  return { primary: { label: "Continue draft", href }, state: "draft", status: link.status === "failed" ? "Email didn't send" : "Email drafted" };
}

export function payParityHome(input: { teachers: PpHomeTeacher[]; links: PpLinkState[]; today: string; warnWeeks?: number }): { comingUp: PpComingUpItem[]; confirmations: PpConfirmation[] } {
  const warn = input.warnWeeks ?? COMING_UP_WEEKS;
  const comingUp: PpComingUpItem[] = [];
  const confirmations: PpConfirmation[] = [];
  for (const t of input.teachers) {
    if (!t.tracked || !t.active) continue;
    const p = t.progress;
    const name = firstName(t.name);
    // Coming up: nearing the next step (not reached, not at the top).
    if (p && !p.atMax && !p.hoursReached && p.remaining !== null && p.remaining > 0) {
      const weeks = p.estimate?.weeks ?? null;
      const within = weeks !== null ? weeks <= warn : p.remaining <= NO_FORECAST_HOURS;
      if (within) {
        const next = p.step + 1;
        const detail = `${hoursText(p.remaining)} hours to go · ${weeks !== null ? `about ${weeksText(weeks)} away` : "no estimate yet"}`;
        const ready = progressReadiness(t);
        if (!ready.ok) {
          comingUp.push({ key: `pp-near-${t.staffId}`, staffId: t.staffId, title: `${name} is nearing Step ${next}`, detail, primary: { label: "Check records", href: `/staff/pay-parity?open=${t.staffId}` }, secondary: view(t.staffId), state: "check", note: ready.reason });
        } else {
          const link = input.links.find((l) => l.staffId === t.staffId && l.kind === "pay_parity_progress" && l.toStep === next);
          const a = emailAction(link, `/email/design?payParity=progress&staffId=${t.staffId}`);
          comingUp.push({ key: `pp-near-${t.staffId}`, staffId: t.staffId, title: `${name} is nearing Step ${next}`, detail: a.status ? `${detail} · ${a.status}` : detail, primary: a.primary, secondary: view(t.staffId), state: a.state, note: null });
        }
      }
    }
    // Needs you: a recorded step whose confirmation hasn't gone yet.
    const c = t.stepChanges[0];
    if (c && days(c.recordedAt.slice(0, 10), input.today) <= CONFIRM_DAYS) {
      const link = input.links.find((l) => l.staffId === t.staffId && l.kind === "pay_parity_step" && l.toStep === c.toStep);
      const a = emailAction(link, `/email/design?payParity=step&staffId=${t.staffId}&stepChangeId=${c.id}`);
      if (a.primary && a.state !== "sent" && a.state !== "check") {
        confirmations.push({
          id: `pp-confirm-${t.staffId}-${c.toStep}`,
          staffId: t.staffId,
          title: `${name} has moved to Step ${c.toStep}`,
          context: `Step ${c.fromStep} to Step ${c.toStep} · effective ${shortDate(c.effectiveFrom)} · ${a.state === "prepare" ? "letter ready to prepare" : a.status ?? ""}`.replace(/ · $/, ""),
          action: a.state === "prepare" ? { label: "Prepare email", href: a.primary.href } : a.primary,
          state: a.state,
        });
      }
    }
  }
  comingUp.sort((x, y) => (x.state === "check" ? 1 : 0) - (y.state === "check" ? 1 : 0) || x.title.localeCompare(y.title));
  return { comingUp, confirmations };
}

// ---- Every teacher's pay parity emails, whenever they're wanted --------------

export type PpEmailChoice = {
  staffId: string;
  name: string;
  /** "Step 4 · 279.15 hours to go · about 10 weeks away" */
  detail: string;
  progress: { state: PpComingUpItem["state"] | "unavailable"; action: PpAction | null; note: string | null; status: string | null };
  /** The most recent recorded step change's confirmation email, if there is one. */
  confirmation: { toStep: number; state: PpComingUpItem["state"]; action: PpAction | null; status: string | null } | null;
};

/** Each tracked teacher's progress email and step confirmation, at any
 * time (Home only shows them as a step gets close). The same checks as Home
 * decide whether a progress email can be prepared. */
export function payParityEmailChoices(input: { teachers: PpHomeTeacher[]; links: PpLinkState[]; today: string }): PpEmailChoice[] {
  const out: PpEmailChoice[] = [];
  for (const t of input.teachers) {
    if (!t.tracked || !t.active) continue;
    const p = t.progress;
    const weeks = p?.estimate?.weeks ?? null;
    const detail = !p
      ? "No approved starting figure yet"
      : p.atMax
        ? `Step ${p.step} · top step`
        : p.hoursReached
          ? `Step ${p.step} · hours reached for Step ${p.step + 1}`
          : `Step ${p.step} · ${p.remaining !== null ? `${hoursText(p.remaining)} hours to go` : "hours to go unknown"}${weeks !== null ? ` · about ${weeksText(weeks)} away` : ""}`;
    const ready = progressReadiness(t);
    let progress: PpEmailChoice["progress"];
    if (!ready.ok || !p) progress = { state: "unavailable", action: null, note: ready.ok ? null : ready.reason, status: null };
    else {
      const link = input.links.find((l) => l.staffId === t.staffId && l.kind === "pay_parity_progress" && l.toStep === p.step + 1);
      const a = emailAction(link, `/email/design?payParity=progress&staffId=${t.staffId}`);
      progress = { state: a.state, action: a.primary, note: null, status: a.status };
    }
    const c = t.stepChanges[0];
    let confirmation: PpEmailChoice["confirmation"] = null;
    if (c) {
      const link = input.links.find((l) => l.staffId === t.staffId && l.kind === "pay_parity_step" && l.toStep === c.toStep);
      const a = emailAction(link, `/email/design?payParity=step&staffId=${t.staffId}&stepChangeId=${c.id}`);
      confirmation = { toStep: c.toStep, state: a.state, action: a.primary, status: a.status };
    }
    out.push({ staffId: t.staffId, name: t.name, detail, progress, confirmation });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}
