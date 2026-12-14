"use client";

// Billing & payment settings on a family account (replaces the old
// "Paying" switch): how the family pays, what's expected and when, their
// bank reference, and which emails they get. Saving changes no invoice,
// payment or balance.

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveFamilyBillingSettings, setFamilyBankReference } from "@/lib/actions/family-billing";
import {
  FREQUENCY_LABEL,
  INVOICE_EMAILS_LABEL,
  PAYMENT_METHOD_LABEL,
  STATEMENT_LABEL,
  WEEKDAYS,
  describeExpectedPayment,
  type FamilyBillingPreferences,
} from "@/lib/billing/preferences";
import { BANK_REFERENCE_MAX } from "@/lib/billing/bank-reference";

const label = "mb-1.5 block text-sm font-medium text-charcoal";
const hint = "mt-1 text-xs text-charcoal/70";

export type ReferenceInfo = {
  /** What families are asked to use now. */
  current: string | null;
  /** Saved as their child's-name reference (false: only worked out, or still the BK reference). */
  saved: boolean;
  manual: boolean;
  childId: string | null;
  /** Older references still recognised in Match payments (BK number, replaced references). */
  previous: string[];
};

export function FamilyBillingSettings({
  billPayerId,
  ready,
  saved,
  prefs,
  reference,
  childOptions,
}: {
  billPayerId: string;
  /** 0103 has been run. */
  ready: boolean;
  /** Settings have been saved for this family (otherwise the defaults are shown). */
  saved: boolean;
  prefs: FamilyBillingPreferences;
  reference: ReferenceInfo;
  childOptions: Array<{ id: string; name: string; current: boolean }>;
}) {
  const [editing, setEditing] = useState(false);
  const [editingRef, setEditingRef] = useState(false);

  return (
    <div className="flex flex-col gap-4 text-sm" data-billing-settings>
      {!ready && (
        <p className="rounded-xl border border-status-action/40 bg-status-actionBg px-3 py-2 text-charcoal" role="status">
          These settings can be saved once the 0103 update has been run in Supabase.
        </p>
      )}

      {!editing ? (
        <dl className="grid grid-cols-[9.5rem_1fr] gap-x-3 gap-y-2">
          <dt className="text-charcoal/70">Payment method</dt>
          <dd className="text-charcoal" data-payment-method={prefs.paymentMethod}>
            {describeExpectedPayment(prefs)}
            {prefs.paymentMethod === "automatic_payment" && <span className="ml-2 rounded-full bg-lilac-50 px-2 py-0.5 text-xs font-semibold text-lilac-700">AP</span>}
          </dd>
          <dt className="text-charcoal/70">Bank reference</dt>
          <dd className="text-charcoal">
            <span className="font-semibold tracking-wide" data-bank-reference>
              {reference.current ?? "None yet"}
            </span>
            {!reference.saved && reference.current && <span className="block text-xs text-charcoal/70">Saved automatically with the next invoice or statement.</span>}
            {reference.previous.length > 0 && <span className="block text-xs text-charcoal/70">Also recognised in Match payments: {reference.previous.join(", ")}</span>}
          </dd>
          {prefs.paymentMethod === "automatic_payment" && (
            <>
              <dt className="text-charcoal/70">Weekly charges</dt>
              <dd className="text-charcoal" data-auto-post={prefs.autoPost ? "on" : "off"}>
                {prefs.autoPost ? "Posted automatically when unchanged" : "Approved by you each week"}
                {prefs.autoPost && (
                  <span className="block text-xs text-charcoal/70">
                    Each Tuesday, when this week&apos;s fees match their last invoice. A fee change waits for you.{prefs.autoPostAuthorisedAt ? ` Set ${new Date(prefs.autoPostAuthorisedAt).toLocaleDateString("en-NZ", { day: "numeric", month: "short", year: "numeric", timeZone: "Pacific/Auckland" })}.` : ""}
                  </span>
                )}
              </dd>
            </>
          )}
          <dt className="text-charcoal/70">Invoice emails</dt>
          <dd className="text-charcoal" data-invoice-emails={prefs.invoiceEmails}>
            {INVOICE_EMAILS_LABEL[prefs.invoiceEmails]}
            {prefs.invoiceEmails === "none" && <span className="block text-xs text-charcoal/70">Invoices are still issued (and owed) when they&apos;re sent or scheduled — just not emailed.</span>}
          </dd>
          <dt className="text-charcoal/70">Statements</dt>
          <dd className="text-charcoal">{STATEMENT_LABEL[prefs.statementFrequency]}</dd>
          <dt className="text-charcoal/70">FamilyBoost statements</dt>
          <dd className="text-charcoal">{prefs.familyBoostStatements ? "Quarterly" : "Off"}</dd>
          <dt className="text-charcoal/70">Overdue reminders</dt>
          <dd className="text-charcoal">{prefs.overdueReminders ? "On" : "Off"}</dd>
        </dl>
      ) : (
        <SettingsForm billPayerId={billPayerId} prefs={prefs} onDone={() => setEditing(false)} />
      )}

      {editingRef && <ReferenceForm billPayerId={billPayerId} reference={reference} childOptions={childOptions} onDone={() => setEditingRef(false)} />}

      {!editing && !editingRef && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-secondary" disabled={!ready} onClick={() => setEditing(true)}>
            Edit settings
          </button>
          <button type="button" className="btn-secondary" disabled={!ready} onClick={() => setEditingRef(true)}>
            Change reference
          </button>
        </div>
      )}
      {!saved && ready && <p className={hint}>Not set up yet: this family has the usual settings (every invoice emailed, statements when you send one).</p>}
      <p className={hint}>
        Earlydesk doesn&apos;t send statements, FamilyBoost statements or reminders automatically yet. These choices are kept for when it does, and a statement can&apos;t be sent while statements are Off.
      </p>
    </div>
  );
}

function SettingsForm({ billPayerId, prefs, onDone }: { billPayerId: string; prefs: FamilyBillingPreferences; onDone: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [method, setMethod] = useState<string>(prefs.paymentMethod);
  const [amount, setAmount] = useState(prefs.expectedAmount !== null ? prefs.expectedAmount.toFixed(2) : "");
  const [freq, setFreq] = useState<string>(prefs.paymentFrequency ?? "");
  const [day, setDay] = useState<string>(String((prefs.paymentFrequency === "monthly" ? prefs.expectedMonthDay : prefs.expectedWeekday) ?? ""));
  const [emails, setEmails] = useState<string>(prefs.invoiceEmails);
  const [statements, setStatements] = useState<string>(prefs.statementFrequency);
  const [boost, setBoost] = useState(prefs.familyBoostStatements);
  const [reminders, setReminders] = useState(prefs.overdueReminders);
  const [autoPost, setAutoPost] = useState(prefs.autoPost);

  return (
    <form
      className="flex flex-col gap-4"
      data-billing-form
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const r = await saveFamilyBillingSettings(billPayerId, { paymentMethod: method, expectedAmount: amount, paymentFrequency: freq, expectedDay: day, invoiceEmails: emails, statementFrequency: statements, familyBoostStatements: boost, overdueReminders: reminders, autoPost: method === "automatic_payment" && autoPost });
          if (!r.ok) setError(r.error);
          else {
            onDone();
            router.refresh();
          }
        });
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className={label} htmlFor="fb-method">Payment method</label>
          <select id="fb-method" className="input" value={method} onChange={(e) => setMethod(e.target.value)}>
            {Object.entries(PAYMENT_METHOD_LABEL).map(([v, l]) => (
              <option key={v} value={v}>{l}</option>
            ))}
          </select>
        </div>
        <div>
          <label className={label} htmlFor="fb-amount">Expected payment amount</label>
          <input id="fb-amount" className="input" inputMode="decimal" placeholder="e.g. 150.00" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </div>
        <div>
          <label className={label} htmlFor="fb-freq">Payment frequency</label>
          <select
            id="fb-freq"
            className="input"
            value={freq}
            onChange={(e) => {
              setFreq(e.target.value);
              setDay("");
            }}
          >
            <option value="">Not set</option>
            {Object.entries(FREQUENCY_LABEL).map(([v, l]) => (
              <option key={v} value={v}>{l}</option>
            ))}
          </select>
        </div>
        <div>
          <label className={label} htmlFor="fb-day">Expected payment day</label>
          <select id="fb-day" className="input" value={day} onChange={(e) => setDay(e.target.value)} disabled={!freq}>
            <option value="">Not set</option>
            {freq === "monthly"
              ? Array.from({ length: 31 }, (_, i) => (
                  <option key={i + 1} value={i + 1}>{`${i + 1}`}</option>
                ))
              : WEEKDAYS.map((d, i) => (
                  <option key={d} value={i + 1}>{d}</option>
                ))}
          </select>
        </div>
        <div>
          <label className={label} htmlFor="fb-emails">Invoice emails</label>
          <select id="fb-emails" className="input" value={emails} onChange={(e) => setEmails(e.target.value)}>
            {Object.entries(INVOICE_EMAILS_LABEL).map(([v, l]) => (
              <option key={v} value={v}>{l}</option>
            ))}
          </select>
          <p className={hint}>With emails off, sending or scheduling an invoice issues it without emailing it.</p>
        </div>
        <div>
          <label className={label} htmlFor="fb-statements">Statements</label>
          <select id="fb-statements" className="input" value={statements} onChange={(e) => setStatements(e.target.value)}>
            {Object.entries(STATEMENT_LABEL).map(([v, l]) => (
              <option key={v} value={v}>{l}</option>
            ))}
          </select>
        </div>
      </div>
      {method === "automatic_payment" && (
        <label className="flex items-start gap-2 text-charcoal" data-auto-post-field>
          <input type="checkbox" className="mt-0.5 h-4 w-4 rounded border-charcoal/30 accent-lilac-600" checked={autoPost} onChange={(e) => setAutoPost(e.target.checked)} />
          <span>
            Post their weekly charge automatically
            <span className="block text-xs text-charcoal/70">
              Each Tuesday, after the week is drafted, their invoice is approved and issued if it isn&apos;t flagged and the fees are exactly the same as their last invoice (emailed only if invoice emails are on). If the fees change, it waits for you. A payment is never assumed: it&apos;s owed until their payment is matched and approved.
            </span>
          </span>
        </label>
      )}
      <label className="flex items-start gap-2 text-charcoal">
        <input type="checkbox" className="mt-0.5 h-4 w-4 rounded border-charcoal/30 accent-lilac-600" checked={boost} onChange={(e) => setBoost(e.target.checked)} />
        <span>Quarterly FamilyBoost statements</span>
      </label>
      <label className="flex items-start gap-2 text-charcoal">
        <input type="checkbox" className="mt-0.5 h-4 w-4 rounded border-charcoal/30 accent-lilac-600" checked={reminders} onChange={(e) => setReminders(e.target.checked)} />
        <span>Overdue reminders</span>
      </label>
      {error && (
        <p role="alert" className="rounded-xl border border-status-action/40 bg-status-actionBg px-3 py-2 text-charcoal">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-secondary" onClick={onDone} disabled={pending}>
          Cancel
        </button>
        <button type="submit" className="btn-primary" disabled={pending}>
          {pending ? "Saving…" : "Save settings"}
        </button>
      </div>
    </form>
  );
}

function ReferenceForm({ billPayerId, reference, childOptions, onDone }: { billPayerId: string; reference: ReferenceInfo; childOptions: Array<{ id: string; name: string; current: boolean }>; onDone: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [choice, setChoice] = useState<string>(reference.manual ? "manual" : reference.childId ?? childOptions.find((c) => c.current)?.id ?? (childOptions[0]?.id || "manual"));
  const [typed, setTyped] = useState(reference.manual ? reference.current ?? "" : "");

  return (
    <form
      className="flex flex-col gap-3 rounded-xl border border-charcoal/10 p-4"
      data-reference-form
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const r = await setFamilyBankReference(billPayerId, choice === "manual" ? { manual: typed } : { childId: choice });
          if (!r.ok) setError(r.error);
          else {
            onDone();
            router.refresh();
          }
        });
      }}
    >
      <p className="font-medium text-charcoal">Bank reference</p>
      <p className={hint}>
        The child&apos;s first name families put on a bank transfer (up to {BANK_REFERENCE_MAX} characters). If another family has a child with the same name, a surname initial is added. Older references keep being recognised in Match payments; nothing is matched or approved automatically.
      </p>
      <div className="flex flex-col gap-2">
        {childOptions.map((c) => (
          <label key={c.id} className="flex items-center gap-2 text-charcoal">
            <input type="radio" name="ref-choice" value={c.id} checked={choice === c.id} onChange={() => setChoice(c.id)} className="accent-lilac-600" />
            <span>
              Use {c.name.split(/\s+/)[0]}&apos;s name{!c.current && <span className="text-xs text-charcoal/70"> (former)</span>}
            </span>
          </label>
        ))}
        <label className="flex items-center gap-2 text-charcoal">
          <input type="radio" name="ref-choice" value="manual" checked={choice === "manual"} onChange={() => setChoice("manual")} className="accent-lilac-600" />
          <span>Type a reference</span>
        </label>
        {choice === "manual" && (
          <input aria-label="Reference" className="input max-w-[14rem]" maxLength={BANK_REFERENCE_MAX} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="e.g. Oliver M" />
        )}
      </div>
      {error && (
        <p role="alert" className="rounded-xl border border-status-action/40 bg-status-actionBg px-3 py-2 text-charcoal">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-secondary" onClick={onDone} disabled={pending}>
          Cancel
        </button>
        <button type="submit" className="btn-primary" disabled={pending}>
          {pending ? "Saving…" : "Save reference"}
        </button>
      </div>
    </form>
  );
}
