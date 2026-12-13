"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveBillingSettings, type BillingSettingsInput } from "@/lib/actions/billing-settings";
import type { BillingSettings } from "@/lib/invoices/billing-settings";

function formatAccount(s: string): string {
  const n = s.replace(/\D/g, "");
  if (n.length < 15 || n.length > 16) return s;
  return [n.slice(0, 2), n.slice(2, 6), n.slice(6, 13), n.slice(13)].join("-");
}

/** Centre details shown on every invoice, the bank account families pay
 * into, and the card payments switch. */
export function BillingSettingsForm({ settings: saved, canEdit = true }: { settings: BillingSettings; canEdit?: boolean }) {
  // Nothing can be changed before the 0101 update, or by a login that isn't an admin.
  const settings = { ...saved, ready: saved.ready && canEdit };
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [v, setV] = useState<BillingSettingsInput>({
    centreName: settings.centreName,
    address: settings.address ?? "",
    licenceNumber: settings.licenceNumber ?? "",
    gstRegistered: settings.gstRegistered === null ? "unset" : settings.gstRegistered ? "yes" : "no",
    gstNumber: settings.gstNumber ?? "",
    email: settings.email ?? "",
    phone: settings.phone,
    bankAccountName: settings.bankAccountName,
    bankAccountNumber: formatAccount(settings.bankAccountNumber),
    cardPaymentsEnabled: settings.cardPaymentsEnabled,
  });
  const set = <K extends keyof BillingSettingsInput>(k: K, value: BillingSettingsInput[K]) => {
    setMsg(null);
    setV((prev) => ({ ...prev, [k]: value }));
  };
  const missing = [!v.address.trim() && "service address", !v.licenceNumber.trim() && "ECE licence number", v.gstRegistered === "unset" && "GST registration"].filter(Boolean) as string[];

  const field = (id: keyof BillingSettingsInput, label: string, hint?: string, mono = false) => (
    <div className="flex flex-col gap-1">
      <label htmlFor={`bill-${id}`} className="text-sm font-medium text-charcoal">
        {label}
      </label>
      <input id={`bill-${id}`} className={`input ${mono ? "tabular-nums" : ""}`} value={v[id] as string} onChange={(e) => set(id, e.target.value as never)} disabled={!settings.ready || pending} data-billing={id} />
      {hint && <p className="text-xs text-charcoal/70">{hint}</p>}
    </div>
  );

  return (
    <form
      className="flex flex-col gap-4"
      data-billing-form
      onSubmit={(e) => {
        e.preventDefault();
        setMsg(null);
        start(async () => {
          const r = await saveBillingSettings(v);
          setMsg(r.ok ? { ok: true, text: "Saved. New invoice emails, PDFs and payment pages use these details." } : { ok: false, text: r.error });
          if (r.ok) router.refresh();
        });
      }}
    >
      {saved.ready && !canEdit && (
        <p role="note" className="rounded-xl border border-charcoal/10 bg-canvas px-3 py-2 text-sm text-charcoal" data-billing-admin-only>
          Only an admin login can change these, because they include the bank account families pay into.
        </p>
      )}
      {!saved.ready && (
        <p role="note" className="rounded-xl border border-status-attention/40 bg-status-attentionBg px-3 py-2 text-sm text-charcoal" data-billing-not-ready>
          These can be changed once the database update <code>0101_billing_settings.sql</code> has been run in Supabase. Until then invoices use the details below.
        </p>
      )}
      {saved.ready && missing.length > 0 && (
        <p role="note" className="rounded-xl border border-status-attention/40 bg-status-attentionBg px-3 py-2 text-sm text-charcoal" data-billing-missing>
          Still needed for FamilyBoost claims: {missing.join(", ")}. Invoices leave out whatever isn&apos;t filled in.
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        {field("centreName", "Centre name on invoices")}
        {field("address", "Service address", "As on your licence.")}
        {field("licenceNumber", "ECE licence number")}
        <div className="flex flex-col gap-1">
          <label htmlFor="bill-gst" className="text-sm font-medium text-charcoal">
            GST
          </label>
          <select id="bill-gst" className="input" value={v.gstRegistered} onChange={(e) => set("gstRegistered", e.target.value as BillingSettingsInput["gstRegistered"])} disabled={!settings.ready || pending} data-billing="gstRegistered">
            <option value="unset">Not set yet</option>
            <option value="yes">GST registered</option>
            <option value="no">Not GST registered</option>
          </select>
        </div>
        {v.gstRegistered === "yes" && field("gstNumber", "GST number", undefined, true)}
        {field("email", "Email for invoice questions", "Replies to invoice emails go here.")}
        {field("phone", "Phone for invoice questions")}
        {field("bankAccountName", "Bank account name", "Exactly as your bank has it.")}
        {field("bankAccountNumber", "Bank account number", "Including the suffix. Check it against your bank before saving a change.", true)}
      </div>

      <fieldset className="rounded-xl border border-charcoal/10 p-3">
        <legend className="px-1 text-sm font-medium text-charcoal">Card payments</legend>
        <label className="flex items-start gap-2 text-sm text-charcoal">
          <input type="checkbox" className="mt-0.5 h-4 w-4 rounded border-charcoal/30 accent-lilac-600" checked={v.cardPaymentsEnabled} onChange={(e) => set("cardPaymentsEnabled", e.target.checked)} disabled={!settings.ready || pending} data-billing="cardPaymentsEnabled" />
          <span>Offer credit and debit card payments on invoices</span>
        </label>
        <p className="mt-1 text-xs text-charcoal/70" data-card-status>
          Not available yet. Card payments stay off, whatever is ticked here, until the Stripe connection has been built, tested in test mode and approved. Families can pay by bank transfer in the meantime.
        </p>
      </fieldset>

      {msg && (
        <p role={msg.ok ? "status" : "alert"} className={`rounded-xl px-3 py-2 text-sm text-charcoal ${msg.ok ? "bg-status-readyBg" : "border border-status-action/40 bg-status-actionBg"}`} data-billing-result>
          {msg.text}
        </p>
      )}
      <div>
        <button type="submit" className="btn-primary" disabled={!settings.ready || pending} data-billing-save>
          {pending ? "Saving…" : "Save invoice details"}
        </button>
      </div>
    </form>
  );
}
