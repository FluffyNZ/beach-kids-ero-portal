// Safety checking, stage 2: the initial and three-yearly checklists.
// Pure: what each check asks (adjusted to the person), whether each step is
// done, what stops completion, and the wording for the PDF. It never
// decides anyone is safe: the decision is always the person signing.
//
// Follows the Children's (Requirements for Safety Checks of Children's
// Workers) Regulations 2015 (regs 5–8 initial, 10–13 periodic), the
// Ministry of Education's interview and reference factsheets, and the
// overseas-convictions changes from 24 October 2026.

export type CheckKind = "initial" | "periodic" | "early_recheck";
export type Value = string | boolean | null | undefined;
export type StepAnswers = Record<string, Value>;
export type ChecklistAnswers = { v: 1; steps: Record<string, StepAnswers> };

export type ProfileDoc = { id: string; category: string; filename: string };

export type ChecklistCtx = {
  kind: CheckKind;
  /** Certificated teacher per Qualifications (confirmed or corrected in step 1). */
  profileCertificated: boolean;
  core: boolean;
  director: boolean;
  documents: ProfileDoc[];
  today: string;
  lastCheckOn: string | null;
  /** NZ date this checklist was started (a sign-off before it is a back-dated record). */
  startedOn?: string | null;
  /** What Earlydesk has on their practising certificate, for step 1 (Teaching Council registration). */
  registrationNote?: string | null;
};

export type FieldType = "yesno" | "yesnona" | "date" | "text" | "longtext" | "tick" | "doc" | "select" | "signature";
export type Option = { value: string; label: string };
export type Field = {
  key: string;
  label: string;
  type: FieldType;
  required?: boolean;
  options?: Option[];
  /** For doc fields: the profile document categories offered first. */
  categories?: string[];
  hint?: string;
  /** Shown (and required) only when this returns true. */
  when?: (a: StepAnswers) => boolean;
};
export type Step = {
  key: string;
  title: string;
  help?: string;
  /** Not required to complete the check. */
  optional?: boolean;
  /** A line of information with nothing to answer. */
  info?: string;
  fields: Field[];
};

const YES = (k: string) => (a: StepAnswers) => a[k] === "yes";
const NO = (k: string) => (a: StepAnswers) => a[k] === "no";

export const PC_CATEGORIES: Option[] = [
  { value: "provisional", label: "Tōmua / Provisional" },
  { value: "full", label: "Pūmau / Full" },
  { value: "subject_to_confirmation", label: "Subject to confirmation" },
  { value: "lat", label: "Limited Authority to Teach" },
  { value: "other", label: "Other" },
];
export const DECISIONS: Option[] = [
  { value: "suitable", label: "Suitable to work as a children's worker" },
  { value: "suitable_conditions", label: "Suitable with conditions" },
  { value: "not_suitable", label: "Not suitable" },
];
export const RISKS: Option[] = [
  { value: "none", label: "No risk identified" },
  { value: "managed", label: "Some risk, managed" },
  { value: "too_high", label: "Risk too high" },
];

/** Whether the checklist treats the person as a certificated teacher (step 1 answer, else the profile). */
export function certificated(ctx: ChecklistCtx, a: ChecklistAnswers): boolean {
  const v = a.steps.about?.certificated;
  return v === "yes" ? true : v === "no" ? false : ctx.profileCertificated;
}

export function emptyAnswers(ctx: ChecklistCtx, meName: string): ChecklistAnswers {
  return { v: 1, steps: { about: { certificated: ctx.profileCertificated ? "yes" : "no" }, signoff: { name: meName, date: ctx.today } } };
}

export function stepsFor(ctx: ChecklistCtx, a: ChecklistAnswers): Step[] {
  const initial = ctx.kind === "initial";
  const cert = certificated(ctx, a);
  const steps: Step[] = [];

  steps.push({
    key: "about",
    title: "About this check",
    fields: [
      { key: "certificated", label: "Certificated teacher with a current practising certificate?", type: "yesno", required: true, hint: ctx.registrationNote || "Filled in from Qualifications. Change it if that's out of date." },
      { key: "owner", label: "Is this person an owner, operator or director, or related to or closely connected with you?", type: "yesno", required: true, hint: ctx.director ? "This person is recorded as a director." : undefined },
      { key: "thirdParty", label: "Independent third party or approved service that did the check (e.g. CV Check NZ)", type: "text", required: true, when: YES("owner") },
      { key: "thirdPartyOn", label: "Date their report was received", type: "date", required: true, when: YES("owner") },
      { key: "thirdPartyDoc", label: "Their report", type: "doc", required: true, when: YES("owner") },
    ],
  });

  if (initial) {
    steps.push({
      key: "identity_primary",
      title: "Identity: primary document",
      help: "A passport, NZ birth certificate (from 1998), citizenship certificate, firearms licence or NZ travel document. Or an electronic identity credential such as RealMe.",
      fields: [
        { key: "doc", label: "Document on their profile", type: "doc", required: true, categories: ["identification"] },
        { key: "sighted", label: "Original document sighted (or RealMe verified)", type: "tick", required: true },
        { key: "sightedOn", label: "Date", type: "date", required: true },
      ],
    });
    steps.push({
      key: "identity_secondary",
      title: "Identity: secondary document",
      help: "A NZ driver licence, Kiwi Access card, community services or SuperGold card, photo ID, IRD number, or a utility bill from the last 6 months.",
      fields: [
        { key: "doc", label: "Document on their profile", type: "doc", required: true, categories: ["secondary_identification"] },
        { key: "sighted", label: "Original document sighted", type: "tick", required: true },
        { key: "sightedOn", label: "Date", type: "date", required: true },
        { key: "photo", label: "Does either document show a photo of them?", type: "yesno", required: true },
        { key: "refereeName", label: "Identity referee's name", type: "text", required: true, when: NO("photo") },
        { key: "refereeContact", label: "Identity referee's phone or email", type: "text", required: true, when: NO("photo") },
        { key: "refereeOk", label: "The referee has known them for 12 months or more, is 16 or over, isn't related, a partner or living at the same address", type: "tick", required: true, when: NO("photo") },
      ],
    });
    steps.push({
      key: "identity_records",
      title: "Identity not used by anyone else",
      fields: [
        { key: "checked", label: "Our staff records checked: nobody else is using this identity", type: "tick", required: true },
        { key: "checkedOn", label: "Date", type: "date", required: true },
      ],
    });
    steps.push({
      key: "names",
      title: "Previous names",
      fields: [
        { key: "changed", label: "Any previous names or name changes?", type: "yesno", required: true },
        { key: "names", label: "Previous names", type: "text", required: true, when: YES("changed") },
        { key: "evidence", label: "Evidence seen (deed poll, marriage certificate, other)", type: "text", required: true, when: YES("changed") },
        { key: "evidenceOn", label: "Date seen", type: "date", required: true, when: YES("changed") },
      ],
    });
    steps.push({
      key: "work_history",
      title: "Five-year work history",
      fields: [
        { key: "doc", label: "CV or application on their profile", type: "doc", required: true, categories: ["cv_interview", "cv_work_history"] },
        { key: "reviewed", label: "Reviewed: covers the last five years", type: "tick", required: true },
        { key: "reviewedOn", label: "Date", type: "date", required: true },
        { key: "gaps", label: "Any gaps explained?", type: "yesnona", required: true },
        { key: "gapsNote", label: "What wasn't explained", type: "text", required: true, when: NO("gaps") },
      ],
    });
    steps.push({
      key: "interview",
      title: "Interview",
      help: "Using the Ministry's safety check interview questions: complaints, convictions, reasons for leaving jobs, child-safety scenarios and views on behaviour.",
      fields: [
        { key: "on", label: "Interview date", type: "date", required: true },
        { key: "by", label: "Interviewed by", type: "text", required: true },
        { key: "method", label: "How", type: "select", required: true, options: [{ value: "in_person", label: "In person" }, { value: "phone", label: "Phone" }, { value: "video", label: "Video" }] },
        { key: "asked", label: "Child-safety questions asked", type: "tick", required: true },
        { key: "complaints", label: "Any complaints ever made about their professional practice?", type: "yesno", required: true },
        { key: "complaintsDetail", label: "What, how they responded, and the outcome", type: "text", required: true, when: YES("complaints") },
        { key: "convicted", label: "Ever convicted of an offence?", type: "yesno", required: true },
        { key: "convictedDetail", label: "Details", type: "text", required: true, when: YES("convicted") },
        { key: "concerns", label: "Did anything in the interview raise a concern?", type: "yesno", required: true },
        { key: "concernsDetail", label: "What", type: "text", required: true, when: YES("concerns") },
        { key: "notes", label: "Interview notes on their profile (optional)", type: "doc", categories: ["cv_interview", "interview_recruitment"] },
      ],
    });
    for (const n of [1, 2]) {
      const req = n === 1;
      steps.push({
        key: `reference${n}`,
        title: n === 1 ? "Reference" : "Second reference",
        optional: !req,
        help: n === 1 ? "At least one referee who isn't related to them. The Ministry suggests two where possible." : undefined,
        fields: [
          { key: "name", label: "Referee's name", type: "text", required: req },
          { key: "role", label: "How they know the applicant", type: "text", required: req },
          { key: "notRelated", label: "Not related to the applicant or part of their extended family", type: "tick", required: req },
          { key: "on", label: "Date contacted", type: "date", required: req },
          { key: "history", label: "Work history confirmed?", type: "yesno", required: req },
          { key: "concerns", label: "Any concerns about them working with children?", type: "yesno", required: req },
          { key: "concernsDetail", label: "What", type: "text", required: true, when: YES("concerns") },
          { key: "again", label: "Would they work with them again?", type: "yesnona" },
        ],
      });
    }
  } else {
    steps.push({
      key: "names",
      title: "Name since the last check",
      fields: [
        { key: "changed", label: `Has their legal name changed since the last check${ctx.lastCheckOn ? ` (${longDate(ctx.lastCheckOn)})` : ""}?`, type: "yesno", required: true },
        { key: "newName", label: "New name", type: "text", required: true, when: YES("changed") },
        { key: "evidence", label: "Evidence seen (deed poll, marriage certificate, other)", type: "text", required: true, when: YES("changed") },
        { key: "evidenceOn", label: "Date seen", type: "date", required: true, when: YES("changed") },
      ],
    });
    steps.push({
      key: "identity_on_file",
      title: "Identification on file",
      optional: true,
      help: "Not required for a recheck, but worth confirming it's still on their profile.",
      fields: [
        { key: "doc", label: "Identification on their profile", type: "doc", categories: ["identification", "secondary_identification"] },
        { key: "reviewed", label: "Reviewed", type: "tick" },
      ],
    });
  }

  steps.push(
    cert
      ? {
          key: "registration",
          title: "Practising certificate (Teaching Council)",
          fields: [
            { key: "number", label: "Teacher registration number", type: "text", required: true },
            { key: "category", label: "Practising certificate", type: "select", required: true, options: PC_CATEGORIES },
            { key: "expiry", label: "Expiry date", type: "date", required: true },
            { key: "checked", label: "Checked on the Teaching Council's online register: current", type: "tick", required: true },
            { key: "checkedOn", label: "Date checked", type: "date", required: true },
            { key: "doc", label: "Certificate on their profile (optional)", type: "doc", categories: ["qualification"] },
          ],
        }
      : {
          key: "registration",
          title: "Professional bodies",
          fields: [
            { key: "body", label: "Any relevant professional, licensing or registration body?", type: "yesno", required: true },
            { key: "bodyName", label: "Which", type: "text", required: true, when: YES("body") },
            { key: "bodyOn", label: "Date checked with them", type: "date", required: true, when: YES("body") },
          ],
        },
  );

  steps.push(
    cert
      ? { key: "police_vet", title: "Police vet", info: "Not needed: the Teaching Council Police vets certificated teachers while their practising certificate is current.", fields: [] }
      : {
          key: "police_vet",
          title: "Police vet",
          help: "Needed unless they were vetted in the last 3 years. Allow up to 20 working days.",
          fields: [
            { key: "doc", label: "Police vet report on their profile", type: "doc", required: true, categories: ["police_vet"] },
            { key: "vetOn", label: "Date of the vet result", type: "date", required: true },
            { key: "result", label: "Result", type: "select", required: true, options: [{ value: "no_info", label: "No information held" }, { value: "released", label: "Information released" }] },
            { key: "reviewed", label: "Released information reviewed", type: "tick", required: true, when: (s) => s.result === "released" },
            { key: "schedule2", label: "Any specified (Schedule 2) offence?", type: "yesno", required: true, when: (s) => s.result === "released" },
            { key: "exemption", label: "Core worker exemption granted?", type: "yesno", required: true, when: (s) => s.result === "released" && s.schedule2 === "yes" && ctx.core },
            { key: "exemptionRef", label: "Exemption reference", type: "text", required: true, when: (s) => s.result === "released" && s.schedule2 === "yes" && ctx.core && s.exemption === "yes" },
          ],
        },
  );

  steps.push(
    !ctx.core
      ? { key: "overseas", title: "Overseas convictions", info: "Not required: non-core children's worker.", fields: [] }
      : cert
        ? { key: "overseas", title: "Overseas convictions", info: "Considered by the Teaching Council for certificated teachers.", fields: [] }
        : {
            key: "overseas",
            title: "Overseas convictions",
            help: "Required for core children's workers: new ones from 24 October 2026, existing ones by 24 April 2027.",
            fields: [
              { key: "lived", label: "Lived overseas for 12 months or more in the last 10 years?", type: "yesno", required: true },
              { key: "countries", label: "Which countries", type: "text", required: true, when: YES("lived") },
              { key: "certificates", label: "Police certificates from those countries", type: "select", required: true, when: YES("lived"), options: [{ value: "obtained", label: "Obtained" }, { value: "requested", label: "Requested, not yet received" }, { value: "not_available", label: "Not available (note why)" }] },
              { key: "certificatesNote", label: "Note", type: "text", required: true, when: (s) => s.lived === "yes" && s.certificates === "not_available" },
              { key: "certificatesDoc", label: "Certificates on their profile (optional)", type: "doc", categories: ["overseas_police_certificate"], when: YES("lived") },
              { key: "declaration", label: "Signed declaration about overseas convictions obtained", type: "tick", required: true },
              { key: "declarationOn", label: "Date", type: "date", required: true },
              { key: "equivalent", label: "Any conviction equivalent to a Schedule 2 offence?", type: "yesno", required: true },
              { key: "exemption", label: "Core worker exemption granted?", type: "yesno", required: true, when: YES("equivalent") },
              { key: "exemptionRef", label: "Exemption reference", type: "text", required: true, when: (s) => s.equivalent === "yes" && s.exemption === "yes" },
            ],
          },
  );

  steps.push(
    initial
      ? {
          key: "other",
          title: "Other information",
          fields: [
            { key: "any", label: "Anything else relevant to the risk assessment?", type: "yesno", required: true },
            { key: "detail", label: "What", type: "text", required: true, when: YES("any") },
          ],
        }
      : {
          key: "other",
          title: "Since the last check",
          fields: [
            { key: "any", label: "Anything new since the last check (complaints, concerns, changes in circumstances)?", type: "yesno", required: true },
            { key: "detail", label: "What", type: "text", required: true, when: YES("any") },
          ],
        },
  );

  steps.push({
    key: "risk",
    title: "Risk assessment",
    help: "Best done once every step above is finished. The decision is yours: nothing here is decided automatically.",
    fields: [
      { key: "risk", label: "Does this person pose a risk to children, and how serious?", type: "select", required: true, options: RISKS },
      { key: "managedHow", label: "How it's managed", type: "text", required: true, when: (s) => s.risk === "managed" },
      { key: "supports", label: "Will they support the centre's child protection policy and culture?", type: "yesno", required: true },
      { key: "reasoning", label: "Reasoning", type: "longtext", required: true },
      { key: "further", label: "Further investigation or action needed?", type: "yesno", required: true },
      { key: "furtherDetail", label: "What, by whom, by when", type: "text", required: true, when: YES("further") },
      { key: "decision", label: "Decision", type: "select", required: true, options: DECISIONS },
      { key: "conditions", label: "Conditions", type: "text", required: true, when: (s) => s.decision === "suitable_conditions" },
      { key: "reviewOn", label: "Review the conditions by", type: "date", required: true, when: (s) => s.decision === "suitable_conditions" },
    ],
  });
  steps.push({
    key: "signoff",
    title: "Declaration and sign-off",
    fields: [
      { key: "name", label: "Completed by", type: "text", required: true },
      { key: "role", label: "Role", type: "text", required: true },
      { key: "date", label: "Date", type: "date", required: true },
      { key: "declaration", label: "I confirm the information above was gathered and reviewed as recorded, and this decision is mine.", type: "tick", required: true },
      { key: "signature", label: "Signature", type: "signature", required: true },
    ],
  });
  return steps;
}

export function visibleFields(step: Step, a: StepAnswers): Field[] {
  return step.fields.filter((f) => !f.when || f.when(a));
}

const filled = (f: Field, v: Value) => (f.type === "tick" ? v === true : typeof v === "string" ? v.trim().length > 0 : v !== null && v !== undefined && v !== false);

export type StepState = "done" | "todo" | "info" | "optional";

export function stepState(step: Step, a: ChecklistAnswers): StepState {
  if (step.info) return "info";
  const s = a.steps[step.key] ?? {};
  const required = visibleFields(step, s).filter((f) => f.required);
  const ok = required.every((f) => filled(f, s[f.key]));
  if (step.optional) return ok && visibleFields(step, s).some((f) => filled(f, s[f.key])) ? "done" : "optional";
  return ok ? "done" : "todo";
}

/** Steps before the risk assessment that still need answers. */
export function stepsToDo(steps: Step[], a: ChecklistAnswers): Step[] {
  return steps.filter((s) => s.key !== "risk" && s.key !== "signoff" && stepState(s, a) === "todo");
}

export function progress(steps: Step[], a: ChecklistAnswers): { done: number; total: number } {
  const counted = steps.filter((s) => !s.info && !s.optional);
  return { done: counted.filter((s) => stepState(s, a) === "done").length, total: counted.length };
}

const ago3y = (today: string) => `${Number(today.slice(0, 4)) - 3}${today.slice(4)}`;

/** Everything a "Yes" above flagged, for the risk assessment to weigh. */
export function concernsFrom(ctx: ChecklistCtx, a: ChecklistAnswers): string[] {
  const s = (k: string) => a.steps[k] ?? {};
  const out: string[] = [];
  if (s("interview").complaints === "yes") out.push(`Interview: complaints about professional practice: ${s("interview").complaintsDetail ?? ""}`);
  if (s("interview").convicted === "yes") out.push(`Interview: conviction disclosed: ${s("interview").convictedDetail ?? ""}`);
  if (s("interview").concerns === "yes") out.push(`Interview: ${s("interview").concernsDetail ?? ""}`);
  if (s("work_history").gaps === "no") out.push(`Work history gaps not explained: ${s("work_history").gapsNote ?? ""}`);
  for (const r of ["reference1", "reference2"]) if (s(r).concerns === "yes") out.push(`${r === "reference1" ? "Referee" : "Second referee"}: ${s(r).concernsDetail ?? ""}`);
  if (s("police_vet").result === "released") out.push(`Police vet: information released${s("police_vet").schedule2 === "yes" ? ", including a specified (Schedule 2) offence" : ""}`);
  if (s("overseas").equivalent === "yes") out.push("Overseas: conviction equivalent to a Schedule 2 offence");
  if (s("overseas").certificates === "requested") out.push("Overseas police certificates requested, not yet received");
  if (s("other").any === "yes") out.push(`${ctx.kind === "initial" ? "Other information" : "Since the last check"}: ${s("other").detail ?? ""}`);
  return out.map((t) => t.replace(/:\s*$/, ""));
}

export function overseasOutcome(ctx: ChecklistCtx, a: ChecklistAnswers): "none_found" | "conviction_found" | "not_applicable" | null {
  if (!ctx.core || certificated(ctx, a)) return null;
  const s = a.steps.overseas ?? {};
  if (s.equivalent === "yes") return "conviction_found";
  if (s.equivalent !== "no") return null;
  return s.lived === "no" ? "not_applicable" : "none_found";
}

/** The date the check counts from: the sign-off date (it can be back-dated), or today. */
export function checkDate(ctx: ChecklistCtx, a: ChecklistAnswers): string {
  const d = a.steps.signoff?.date;
  return typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= ctx.today && d >= "2000-01-01" ? d : ctx.today;
}

/** The sign-off date when it's earlier than the day this checklist was started (a back-dated record), else null. */
export function backdatedTo(ctx: ChecklistCtx, a: ChecklistAnswers): string | null {
  const d = checkDate(ctx, a);
  return ctx.startedOn && d < ctx.startedOn ? d : null;
}

/** What still stops the check being completed (empty when it can be). */
export function completionProblems(ctx: ChecklistCtx, a: ChecklistAnswers): string[] {
  const steps = stepsFor(ctx, a);
  const problems: string[] = stepsToDo(steps, a).map((s) => `${s.title} isn't finished.`);
  const risk = a.steps.risk ?? {};
  const pv = a.steps.police_vet ?? {};
  const os = a.steps.overseas ?? {};
  const checkedOn = checkDate(ctx, a);
  if (!certificated(ctx, a) && typeof pv.vetOn === "string" && pv.vetOn && pv.vetOn < ago3y(checkedOn))
    problems.push(checkedOn < ctx.today ? "The Police vet was more than 3 years old on the sign-off date: a new vet is needed." : "The Police vet is more than 3 years old: a new vet is needed.");
  if (typeof pv.vetOn === "string" && pv.vetOn > ctx.today) problems.push("The Police vet date can't be in the future.");
  if (stepState(steps.find((s) => s.key === "risk")!, a) !== "done") problems.push("Risk assessment isn't finished.");
  if (risk.further === "yes") problems.push("Further investigation is still open: the check stays in progress until it's resolved.");
  if (risk.risk === "too_high" && risk.decision && risk.decision !== "not_suitable") problems.push("A risk that's too high can only be recorded as Not suitable.");
  const blocked = ctx.core && ((pv.schedule2 === "yes" && pv.exemption !== "yes") || (os.equivalent === "yes" && os.exemption !== "yes"));
  if (blocked && risk.decision && risk.decision !== "not_suitable") problems.push("Without a core worker exemption, a specified offence means they can't be employed as a core worker: record Not suitable, or mark them non-core first.");
  if (stepState(steps.find((s) => s.key === "signoff")!, a) !== "done") problems.push("Declaration and sign-off aren't finished.");
  const so = a.steps.signoff ?? {};
  if (typeof so.date === "string" && so.date > ctx.today) problems.push("The sign-off date can't be in the future.");
  if (typeof so.date === "string" && so.date && so.date < "2000-01-01") problems.push("Check the sign-off date.");
  return Array.from(new Set(problems));
}

// ---------------------------------------------------------------------------
// Wording for the PDF (and the summary before completing)
// ---------------------------------------------------------------------------

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export function longDate(d: string | null | undefined): string {
  if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return "—";
  const [y, m, day] = d.split("-").map(Number);
  return `${day} ${MONTHS[m - 1]} ${y}`;
}

export function answerText(f: Field, v: Value, ctx: ChecklistCtx): string {
  if (v === undefined || v === null || v === "") return "—";
  switch (f.type) {
    case "yesno":
    case "yesnona":
      return v === "yes" ? "Yes" : v === "no" ? "No" : v === "na" ? "Not applicable" : String(v);
    case "tick":
      return v === true ? "Yes" : "No";
    case "date":
      return longDate(String(v));
    case "select":
      return f.options?.find((o) => o.value === v)?.label ?? String(v);
    case "doc": {
      const d = ctx.documents.find((x) => x.id === v);
      return d ? (d.filename.endsWith("(protected)") ? d.filename : `${d.filename} (on profile)`) : "Document no longer on the profile";
    }
    case "signature":
      return "Signed";
    default:
      return String(v);
  }
}

export type SummarySection = { title: string; lines: Array<{ label: string; value: string }>; info?: string };

export function summarySections(ctx: ChecklistCtx, a: ChecklistAnswers): SummarySection[] {
  return stepsFor(ctx, a)
    .filter((s) => s.key !== "signoff")
    .map((s) => {
      const ans = a.steps[s.key] ?? {};
      return {
        title: s.title,
        info: s.info,
        lines: visibleFields(s, ans)
          .filter((f) => f.type !== "signature" && (!s.optional || filledAny(ans)))
          .filter((f) => f.required || (ans[f.key] !== undefined && ans[f.key] !== "" && ans[f.key] !== null))
          .map((f) => ({ label: f.label, value: answerText(f, ans[f.key], ctx) })),
      };
    })
    .filter((s) => s.info || s.lines.length > 0);
}
function filledAny(ans: StepAnswers): boolean {
  return Object.values(ans).some((v) => v !== undefined && v !== null && v !== "" && v !== false);
}

/** The NZ calendar date of a timestamp (created_at is stored in UTC). */
export function nzDateOf(ts: string): string {
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? ts.slice(0, 10) : new Intl.DateTimeFormat("en-CA", { timeZone: "Pacific/Auckland" }).format(d);
}

export function checkReference(checkId: string, completedOn: string): string {
  return `BK-SC-${completedOn.slice(0, 4)}-${checkId.replace(/-/g, "").slice(0, 6).toUpperCase()}`;
}

/** The checklist's context from what the database says about the person (server and page alike). */
export function checklistCtx(d: {
  today: string;
  check: { kind: CheckKind; createdAt?: string | null };
  person: { certificated: boolean; workerType: "core" | "non_core"; director: boolean; lastCheckOn: string | null; registration?: RegistrationForChecklist | null };
  documents: Array<{ id: string; category: string; filename: string }>;
}): ChecklistCtx {
  return {
    kind: d.check.kind,
    profileCertificated: d.person.certificated,
    core: d.person.workerType === "core",
    director: d.person.director,
    documents: d.documents.map((x) => ({ id: x.id, category: x.category, filename: x.filename })),
    today: d.today,
    lastCheckOn: d.person.lastCheckOn,
    startedOn: d.check.createdAt ? nzDateOf(d.check.createdAt) : null,
    registrationNote: registrationNote(d.person.registration ?? null),
  };
}

export type RegistrationForChecklist = {
  source: "records" | "notes";
  label: string;
  expiry: string | null;
  state: string;
  registrationNumber: string | null;
  verifiedOn: string | null;
  awaiting: boolean;
  lastCheck: { on: string; result: string } | null;
};

/** Step 1's note: the certificate on file, its expiry and register check, in plain words. Never says "verified" without a matching check. */
export function registrationNote(r: RegistrationForChecklist | null): string | null {
  if (!r) return null;
  const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-NZ", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  const parts: string[] = [];
  if (r.source === "notes") {
    parts.push(`From Qualifications notes (not yet moved to registration records): ${r.label}${r.expiry ? `, expires ${day(r.expiry)}` : ""}.`);
    parts.push("Not checked against the Teaching Council register in Earlydesk.");
  } else if (!r.expiry && r.state !== "not_held") {
    parts.push(`No practising certificate expiry on file${r.registrationNumber ? ` (registration ${r.registrationNumber})` : ""}.`);
  } else if (r.state === "not_held") {
    parts.push("Recorded as not holding a practising certificate.");
  } else {
    parts.push(`On file: ${r.label}${r.registrationNumber ? `, registration ${r.registrationNumber}` : ""}, ${r.state === "expired" ? "expired" : "expires"} ${day(r.expiry!)}.`);
    if (r.verifiedOn) parts.push(`Register checked ${day(r.verifiedOn)}.`);
    else if (r.awaiting) parts.push(`Awaiting verification: no matching register check yet${r.lastCheck ? ` (last check ${day(r.lastCheck.on)}: ${r.lastCheck.result === "matches" ? "matched earlier details" : r.lastCheck.result === "differs" ? "differed" : "not found"})` : ""}.`);
  }
  parts.push("Change the answer if that's out of date.");
  return parts.join(" ");
}

/** Saved answers, or a fresh set when the draft is empty or unreadable. */
export function readAnswers(raw: unknown, ctx: ChecklistCtx, meName: string): ChecklistAnswers {
  if (raw && typeof raw === "object" && (raw as any).v === 1 && (raw as any).steps && typeof (raw as any).steps === "object") return raw as ChecklistAnswers;
  return emptyAnswers(ctx, meName);
}
