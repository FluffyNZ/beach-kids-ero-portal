import { EARLYDESK_BACKGROUND, EARLYDESK_HEADING, EARLYDESK_TEXT, MAX_BLOCKS, type Block, type Design } from "@/lib/email-design/model";
import { COUNCIL_FEES, FUNDED_NOTE_ID, fundedRenewal } from "@/lib/certificates/fees";
import { escapeHtml } from "@/lib/email-design/sanitize";

const RENEWAL_GUIDE = "https://teachingcouncil.nz/en/maintain-my-practising-certificate/manage-my-practising-certificate/apply-to-renew-your-practising-certificate";
const MENTOR_GUIDE = "https://teachingcouncil.nz/en/become-a-teacher/Induction-and-mentoring/taking-part-in-induction-and-mentoring";
const dateFormat = new Intl.DateTimeFormat("en-NZ", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" });

// A name or other saved field is literal text, never an editor merge field.
const html = (value: string) => escapeHtml(value.trim()).replace(/\{\{/g, "｛｛");
const paragraph = (id: string, content: string): Extract<Block, { type: "text" }> => ({
  id: `cert-${id}`,
  type: "text",
  html: `<p>${content}</p>`,
  style: { ...EARLYDESK_TEXT },
});
const step = (number: number, title: string, content: string) =>
  paragraph(`step-${number}`, `<strong><span style="color:#8c491a">${number}.</span> ${title}</strong><br>${content}`);

const submission = "Complete the declarations, give consent for the Police vet and upload any documents requested.";
const legacyStep = step(3, "Submit your application", submission + " Submit and pay if prompted.");
const submit = () => step(3, "Submit your application", submission + " Then submit your application.");
const fundedNote = () => paragraph("fees-funded", `<strong>Good news — your renewal is funded.</strong><br>The Government covers the <a href="${COUNCIL_FEES}">standard renewal fee and levy</a>, so there’s nothing to pay if you apply on time. Please apply before your certificate expires to avoid a possible late fee.`);
const feeNote = (expiry: string, today: string) => fundedRenewal(expiry, today)
  ? fundedNote()
  : paragraph("fees", `<strong>Renewal costs</strong><br>Please check the <a href="${COUNCIL_FEES}">Teaching Council’s current fees and levies</a> before you apply. A late fee may apply if your certificate has expired.`);

/** Only refresh the original, unedited wording. Leave custom sections and
 * deliberate deletions alone. Existing drafts used to mention payment in step 3. */
export function refreshRenewalFees(design: Design, expiry: string, today: string, approved = false): Design {
  const current = feeNote(expiry, today);
  const funded = design.blocks.find(b => b.id === FUNDED_NOTE_ID);
  if (funded && current.id !== funded.id && funded.type === "text" && funded.html === fundedNote().html) {
    return { ...design, blocks: design.blocks.map(b => b === funded ? { ...funded, id: current.id, html: current.html } : b) };
  }
  if (funded || approved || design.blocks.length >= MAX_BLOCKS || design.blocks.some(b => b.id === "cert-fees")) return design;
  const old = design.blocks.find(b => b.id === "cert-step-3" && b.type === "text" && b.html === legacyStep.html);
  if (!old || !design.blocks.some(b => b.id === "cert-expiry")) return design;
  const blocks = design.blocks.flatMap(b => b.id === "cert-expiry" ? [b, current] : [b === old ? { ...old, html: submit().html } : b]);
  return { ...design, blocks };
}

/** One teacher's editable renewal email. Both dates are NZ calendar days (YYYY-MM-DD). */
export function certificateDesign(input: {
  firstName: string;
  expiry: string;
  category: string;
  endorser: { name: string; registration: string; email: string } | null;
  senderName: string;
  senderRole: string;
  centreName: string;
  today: string;
}): { design: Design; subject: string; previewText: string } {
  const { expiry, today, endorser, category } = input;
  const date = dateFormat.format(new Date(`${expiry}T00:00:00Z`));
  const overdue = expiry < today;
  const provisional = /t[ōo]mua|prov\b|provisional/i.test(category);
  const nextSteps = provisional || overdue;
  const intro = overdue
    ? "The expiry date we have on file has passed. Could you please check in with me today? If you’ve already renewed, just let me know so I can update our records."
    : expiry === today
      ? "Our records show that your practising certificate expires today. Could you please let me know where things are up to?"
      : provisional
        ? "Your practising certificate is coming up for renewal. Could we find a time this week to talk through your next steps?"
        : "Just a heads-up that your practising certificate is coming up for renewal. If you haven’t already applied, could you get it underway this week?";

  const details = endorser
    ? `<strong>Full name:</strong> ${html(endorser.name)}<br><strong>Registration number:</strong> ${html(endorser.registration)}<br><strong>Email:</strong> <a href="mailto:${html(endorser.email)}">${html(endorser.email)}</a>`
    : "Check with our centre manager who will endorse you. You’ll need their full legal name, teacher registration number and email address.";
  const first = provisional
    ? step(1, "Catch up with your mentor", "Talk through your induction and mentoring. Check with your professional leader whether to apply for Tūturu / Full 1 or renew Tōmua.")
    : step(1, endorser ? "Your endorser" : "Check who’ll endorse you", details);
  const second = provisional
    ? step(2, "Get your application ready", `${details}<br>Log in to My Rawa and choose the application you’ve agreed on.`)
    : step(2, "Start your renewal in My Rawa", "Select “Maintain my practising certificate”, then follow the renewal prompts. Check your details and teaching positions for the last five years.");
  const signature = [input.senderRole, input.centreName].filter(Boolean).map(html).join(" | ");
  return {
    subject: nextSteps ? "Your practising certificate: next steps" : `Renewing your practising certificate by ${date}`,
    previewText: `Your practising certificate ${overdue ? "was due for renewal" : "expires"} on ${date}. Here’s what to do next.`,
    design: {
      version: 1,
      theme: "earlydesk",
      background: EARLYDESK_BACKGROUND,
      blocks: [
        { id: "cert-logo", type: "logo", width: 96, align: "center" },
        { id: "cert-banner", type: "banner", art: { builtin: "sunrise" }, tint: "#f4eee4", kicker: "Practising certificate", title: nextSteps ? "Your next steps" : "Time to renew" },
        { id: "cert-greeting", type: "heading", html: `Kia ora${input.firstName ? " " + html(input.firstName) : ""},`, style: { ...EARLYDESK_HEADING } },
        paragraph("intro", intro),
        {
          id: "cert-expiry",
          type: "text",
          panel: "sea",
          html: `<p>${overdue ? "Expiry on file" : "Expires on"}: <strong>${date}</strong>${category ? `<br>Certificate: <strong>${html(category)}</strong>` : ""}</p>`,
          style: { ...EARLYDESK_TEXT, color: "#134d54" },
        },
        feeNote(expiry, today),
        first,
        second,
        submit(),
        { id: "cert-login", type: "button", label: "Log in to My Rawa", url: "https://teachingcouncil.nz/en/login", color: "#105661", align: "left" },
        paragraph("guide", provisional ? `<a href="${MENTOR_GUIDE}">Induction and mentoring guide</a>` : `<a href="${RENEWAL_GUIDE}">Teaching Council renewal guide</a>`),
        { id: "cert-divider", type: "divider", color: "#e1e8e8" },
        paragraph("reply", "Once it’s approved, let me know so I can update Earlydesk. If you’d like a hand, pop in and we’ll go through it together."),
        paragraph("signoff", `Ngā mihi nui,<br><strong>${html(input.senderName)}</strong><br>${signature}`),
      ],
    },
  };
}
