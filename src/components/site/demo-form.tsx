"use client";

// "Book a demo" form for the public homepage.
//
// Not switched on yet: submitting checks the fields and then stops. It
// makes no request, sends no email, saves nothing and never says a demo is
// booked. When Ethan approves the wording and the destination, a server
// action will send the enquiry by email (see the note in the handover);
// until then DEMO_ENQUIRIES_ENABLED stays false.
//
// `reviewMode` (used only by the review preview, never on earlydesk.nz)
// also shows exactly what the enquiry email would look like.

import { useState } from "react";
import { cn } from "@/lib/utils";

export const DEMO_ENQUIRIES_ENABLED = false;

type Fields = { name: string; centre: string; email: string; simplify: string };
const EMPTY: Fields = { name: "", centre: "", email: "", simplify: "" };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function DemoForm({ reviewMode = false }: { reviewMode?: boolean }) {
  const [f, setF] = useState<Fields>(EMPTY);
  const [errors, setErrors] = useState<Partial<Record<keyof Fields, string>>>({});
  const [submitted, setSubmitted] = useState<Fields | null>(null);

  const set = (k: keyof Fields) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: e.target.value }));

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const errs: typeof errors = {};
    if (!f.name.trim()) errs.name = "Please add your name.";
    if (!f.centre.trim()) errs.centre = "Please add your centre's name.";
    if (!f.email.trim()) errs.email = "Please add your work email.";
    else if (!EMAIL_RE.test(f.email.trim())) errs.email = "That email doesn't look quite right.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    // Deliberately no fetch / server action here while enquiries are off.
    setSubmitted({ name: f.name.trim(), centre: f.centre.trim(), email: f.email.trim(), simplify: f.simplify.trim() });
  };

  if (submitted) {
    return (
      <div className="space-y-4" data-demo-result>
        <div role="status" className="rounded-xl bg-canvas p-4">
          <p className="text-base font-semibold text-charcoal">Thanks, {submitted.name.split(" ")[0]}.</p>
          <p className="mt-1 text-sm text-charcoal/80">
            Demo requests aren&apos;t switched on yet, so this hasn&apos;t been sent and no time has been booked.
          </p>
          <button
            type="button"
            onClick={() => setSubmitted(null)}
            className="mt-3 rounded text-sm font-medium text-lilac-700 underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-700"
          >
            Edit your details
          </button>
        </div>
        {reviewMode && <EnquiryPreview f={submitted} />}
      </div>
    );
  }

  return (
    <form noValidate onSubmit={onSubmit} className="space-y-4" data-demo-form aria-describedby="demo-form-note">
      <Field id="demo-name" label="Name" error={errors.name}>
        <input id="demo-name" autoComplete="name" value={f.name} onChange={set("name")} className="input min-h-[44px]" aria-invalid={!!errors.name} aria-describedby={errors.name ? "demo-name-error" : undefined} />
      </Field>
      <Field id="demo-centre" label="Centre" error={errors.centre}>
        <input id="demo-centre" autoComplete="organization" value={f.centre} onChange={set("centre")} className="input min-h-[44px]" aria-invalid={!!errors.centre} aria-describedby={errors.centre ? "demo-centre-error" : undefined} />
      </Field>
      <Field id="demo-email" label="Work email" error={errors.email}>
        <input id="demo-email" type="email" inputMode="email" autoComplete="email" value={f.email} onChange={set("email")} className="input min-h-[44px]" aria-invalid={!!errors.email} aria-describedby={errors.email ? "demo-email-error" : undefined} />
      </Field>
      <Field id="demo-simplify" label="What would you most like to simplify?" optional>
        <textarea id="demo-simplify" rows={3} value={f.simplify} onChange={set("simplify")} className="input" placeholder="For example: covering the roster when someone's away" />
      </Field>
      <button type="submit" className="btn-primary min-h-[48px] w-full text-base sm:w-auto sm:px-6">
        Request a demo
      </button>
      <p id="demo-form-note" className="text-sm text-charcoal/70">
        We&apos;ll only use your details to reply about Earlydesk.
      </p>
    </form>
  );
}

function Field({ id, label, error, optional, children }: { id: string; label: string; error?: string; optional?: boolean; children: React.ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-charcoal">
        {label}
        {optional && <span className="ml-1 font-normal text-charcoal/60">(optional)</span>}
      </label>
      {children}
      {error && (
        <p id={`${id}-error`} className="mt-1 text-sm text-status-action">
          {error}
        </p>
      )}
    </div>
  );
}

/** Review only: the email Ethan would receive once enquiries are switched on. */
function EnquiryPreview({ f }: { f: Fields }) {
  return (
    <div className="overflow-hidden rounded-2xl border border-dashed border-lilac-600/50 bg-lilac-50" data-enquiry-preview>
      <p className="border-b border-lilac-600/20 px-5 py-3 text-xs font-semibold uppercase tracking-[0.08em] text-lilac-700">
        For review · how this enquiry would reach you
      </p>
      <dl className="space-y-1 px-5 pt-4 text-sm">
        <Row k="To">Your enquiries inbox (address to be chosen)</Row>
        <Row k="From">Earlydesk website, sent by the email service Earlydesk already uses for invoices</Row>
        <Row k="Reply to">{f.email}</Row>
        <Row k="Subject">Demo request: {f.centre}</Row>
      </dl>
      <div className="mx-5 my-4 rounded-xl border border-charcoal/10 bg-white p-4 text-sm text-charcoal">
        <p>New demo request from the Earlydesk website.</p>
        <p className="mt-3">
          <b>Name:</b> {f.name}
          <br />
          <b>Centre:</b> {f.centre}
          <br />
          <b>Work email:</b> {f.email}
          <br />
          <b>Would most like to simplify:</b> {f.simplify || <span className="text-charcoal/60">(left blank)</span>}
        </p>
        <p className="mt-3 text-charcoal/70">Reply to this email to arrange a time. Nothing has been booked automatically.</p>
      </div>
      <p className={cn("px-5 pb-4 text-xs text-charcoal/70")}>Nothing was sent from this preview.</p>
    </div>
  );
}

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-2">
      <dt className="w-20 shrink-0 text-charcoal/60">{k}</dt>
      <dd className="min-w-0 break-words text-charcoal">{children}</dd>
    </div>
  );
}
