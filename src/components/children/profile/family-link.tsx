"use client";

// The family account a child belongs to, on the Whānau tab (p213). One
// account, shown once. Changing it means choosing an existing account from a
// list (by the account itself, not by typing a name) or deliberately creating
// a new one, with who is affected shown first.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { familyAccountChoices, previewFamilyLink, linkChildToFamily, createFamilyForChild, type FamilyChoice, type FamilyLinkPreview } from "@/lib/actions/family-link";

type Current = { id: string; name: string; email: string | null; phone: string | null } | null;
const list = (names: string[]) => (names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

export type FamilyContactOption = { id: string; name: string; relationship: string | null; email: string | null; phone: string | null };

export function FamilyLink({
  childId,
  firstName,
  current,
  unlistedNote,
  siblings,
  canSeeMoney,
  contacts = [],
  startOpen = false,
}: {
  childId: string;
  firstName: string;
  current: Current;
  unlistedNote: string | null;
  siblings: Array<{ id: string; full_name: string }>;
  canSeeMoney: boolean;
  /** The child's own contacts (parents and guardians first, never anyone who must not have access): offered when creating a new account, so their email and phone come across. */
  contacts?: FamilyContactOption[];
  startOpen?: boolean;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<"view" | "choose" | "create">(startOpen ? "choose" : "view");
  const [choices, setChoices] = useState<FamilyChoice[] | null>(null);
  const [picked, setPicked] = useState<string>("");
  const [preview, setPreview] = useState<FamilyLinkPreview | null>(null);
  const [form, setForm] = useState({ name: "", email: "", phone: "" });
  const [existing, setExisting] = useState<FamilyChoice | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    if (mode === "view" || choices) return;
    start(async () => {
      const r = await familyAccountChoices().catch(() => ({ ok: false as const, error: "Family accounts couldn't be read just now." }));
      if (!r.ok) return setError(r.error);
      setChoices(r.accounts);
    });
  }, [mode, choices]);

  useEffect(() => {
    if (mode !== "choose" || !picked) return setPreview(null);
    start(async () => {
      setPreview(await previewFamilyLink(childId, picked === "none" ? null : picked).catch(() => ({ ok: false as const, error: "That couldn't be checked just now." })));
    });
  }, [mode, picked, childId]);

  const finish = (message: string) => {
    setDone(message);
    setMode("view");
    setPicked("");
    setPreview(null);
    setExisting(null);
    router.refresh();
  };
  const link = () => {
    setError(null);
    start(async () => {
      const r = await linkChildToFamily({ childId, billPayerId: picked === "none" ? null : picked, expectedCurrentId: current?.id ?? null }).catch(() => ({ ok: false as const, error: "That couldn't be saved. Refresh to see what's on file." }));
      if (!r.ok) return setError(r.error);
      finish(r.message);
    });
  };
  const create = (confirmSeparate: boolean) => {
    setError(null);
    start(async () => {
      const r = await createFamilyForChild({ childId, ...form, expectedCurrentId: current?.id ?? null, confirmSeparate }).catch(() => ({ ok: false as const, error: "That couldn't be saved. Refresh to see what's on file." }));
      if (!r.ok) {
        setExisting("existing" in r ? r.existing : null);
        return setError(r.error);
      }
      finish(r.message);
    });
  };
  const pv = preview && preview.ok ? preview : null;
  const linkCls = "text-sm font-medium text-lilac-700 underline-offset-4 hover:underline";

  return (
    <div className="flex flex-col gap-3 text-sm text-charcoal" data-family-link={current?.id ?? "none"}>
      {done && <p role="status" className="rounded-xl bg-status-readyBg px-3.5 py-2.5 font-medium" data-family-link-saved>{done}</p>}
      {error && <p role="alert" className="rounded-xl bg-status-actionBg px-3.5 py-2.5" data-family-link-error>{error}</p>}
      {current ? (
        <div className="flex flex-col gap-0.5" data-family-current>
          <p className="font-semibold">{current.name}</p>
          <p>{current.phone ? <a href={`tel:${current.phone.replace(/[^\d+]/g, "")}`} className="underline-offset-4 hover:underline">{current.phone}</a> : <span className="text-charcoal/70">No phone recorded</span>}</p>
          <p className="break-all">{current.email ? <a href={`mailto:${current.email}`} className="underline-offset-4 hover:underline">{current.email}</a> : <span className="text-charcoal/70">No email recorded</span>}</p>
          {siblings.length > 0 && <p className="mt-1 text-charcoal/70">Shared with {list(siblings.map((s) => s.full_name.split(" ")[0]))}.</p>}
          {canSeeMoney && <Link href={`/finances/clients/${current.id}`} className={`${linkCls} mt-1 inline-flex min-h-[44px] items-center`} data-family-open>Open the family account</Link>}
        </div>
      ) : (
        <p className="rounded-xl bg-status-attentionBg px-3.5 py-2.5" data-family-none><span className="font-semibold">No family account linked.</span> Fees can&apos;t be invoiced until one is.{unlistedNote ? ` Note: ${unlistedNote}` : ""}</p>
      )}

      {mode === "view" && (
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          <button type="button" className={`${linkCls} min-h-[44px]`} onClick={() => { setDone(null); setError(null); setMode("choose"); }} data-family-change>{current ? "Change family account" : "Link a family account"}</button>
        </div>
      )}

      {mode === "choose" && (
        <div className="flex flex-col gap-3 rounded-xl border border-charcoal/10 p-3" data-family-choose>
          <label className="flex flex-col gap-1.5 font-semibold">
            Choose the account that pays for {firstName}
            <select className="input h-11 font-normal" value={picked} onChange={(e) => { setError(null); setPicked(e.target.value); }} disabled={!choices} data-family-select>
              <option value="">{choices ? "Choose an account…" : "Loading…"}</option>
              {(choices ?? []).filter((c) => c.id !== current?.id).map((c) => (
                <option key={c.id} value={c.id}>{c.name}{c.emailHint ? ` · ${c.emailHint}` : ""}{c.children.length ? ` · ${list(c.children)}` : " · no children enrolled"}</option>
              ))}
              {current && <option value="none">No account (unlink)</option>}
            </select>
          </label>
          {preview && !preview.ok && <p role="alert" className="rounded-xl bg-status-attentionBg px-3 py-2">{preview.error}</p>}
          {pv && (
            <ul className="flex list-disc flex-col gap-1 pl-5" data-family-preview>
              {pv.target ? <li>{firstName} will be billed with <span className="font-semibold">{pv.target.name}</span>{pv.joins.length ? `, alongside ${list(pv.joins)}` : ", with no other children on the account"}.</li> : <li>{firstName} will have no family account. Their fees can&apos;t be invoiced until one is linked.</li>}
              {pv.leavesBehind.length > 0 && <li>{list(pv.leavesBehind)} {pv.leavesBehind.length === 1 ? "stays" : "stay"} on the current account.</li>}
              {pv.openInvoices > 0 && <li><span className="font-semibold">{pv.openInvoices} draft invoice{pv.openInvoices === 1 ? "" : "s"}</span> on the current account include {firstName}. They aren&apos;t changed here: review them in Weekly fees afterwards.</li>}
              <li>Invoices already issued stay with the account they were issued to. Who can collect {firstName} doesn&apos;t change.</li>
            </ul>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-secondary min-h-[44px]" onClick={() => { setMode("view"); setPicked(""); setError(null); }} disabled={pending}>Cancel</button>
            <button type="button" className="btn-primary min-h-[44px]" onClick={link} disabled={pending || !pv || pv.same} data-family-link-save>{pending ? "Working…" : picked === "none" ? "Unlink" : "Link this account"}</button>
          </div>
          <button type="button" className={`${linkCls} min-h-[44px] self-start`} onClick={() => { setError(null); setMode("create"); }} data-family-new>The family isn&apos;t in the list: create a new account</button>
        </div>
      )}

      {mode === "create" && (
        <div className="flex flex-col gap-3 rounded-xl border border-charcoal/10 p-3" data-family-create>
          <p className="font-semibold">New family account</p>
          <p className="text-charcoal/70">Only for a family that has no account yet. To fix a spelling, open the family account and edit it there.</p>
          {contacts.length > 0 && (
            <div role="group" aria-label={`Start from one of ${firstName}'s contacts`} data-family-contacts>
              <p className="mb-1.5 text-charcoal/70">Start from one of {firstName}&apos;s contacts</p>
              <div className="flex flex-wrap gap-1.5">
                {contacts.map((c) => (
                  <button key={c.id} type="button" aria-pressed={form.name === c.name} className={`min-h-[40px] rounded-full border px-3 text-sm font-medium ${form.name === c.name ? "border-lilac-600 bg-lilac-100" : "border-charcoal/15 bg-white hover:bg-lilac-50"}`} onClick={() => { setExisting(null); setForm({ name: c.name, email: c.email ?? "", phone: c.phone ?? "" }); }} data-family-contact={c.name}>
                    {c.name}{c.relationship ? ` (${c.relationship})` : ""}{c.email ? "" : " · no email"}
                  </button>
                ))}
              </div>
              <p className="mt-1.5 text-[13px] text-charcoal/70">Their name, email and phone are copied to the new account. It doesn&apos;t change whether they can collect {firstName}.</p>
            </div>
          )}
          <label className="flex flex-col gap-1.5">Name of the person who pays<input className="input h-11" value={form.name} onChange={(e) => { setExisting(null); setForm((f) => ({ ...f, name: e.target.value })); }} data-family-name /></label>
          <label className="flex flex-col gap-1.5">Email for invoices<input type="email" className="input h-11" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} data-family-email /></label>
          <label className="flex flex-col gap-1.5">Phone<input className="input h-11" value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} /></label>
          {existing && (
            <div className="rounded-xl bg-status-attentionBg px-3 py-2.5" data-family-existing>
              <p><span className="font-semibold">{existing.name}</span>{existing.emailHint ? ` · ${existing.emailHint}` : ""}{existing.children.length ? ` · ${list(existing.children)}` : ""}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" className="btn-secondary min-h-[44px]" onClick={() => { setMode("choose"); setPicked(existing.id); setExisting(null); setError(null); }} data-family-use-existing>Use this account</button>
                <button type="button" className="btn-secondary min-h-[44px]" onClick={() => create(true)} disabled={pending} data-family-separate>It&apos;s a different family: create anyway</button>
              </div>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-secondary min-h-[44px]" onClick={() => { setMode("choose"); setError(null); setExisting(null); }} disabled={pending}>Back</button>
            <button type="button" className="btn-primary min-h-[44px]" onClick={() => create(false)} disabled={pending || form.name.trim().length < 2} data-family-create-save>{pending ? "Working…" : "Create and link"}</button>
          </div>
        </div>
      )}
    </div>
  );
}
