"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { finishWelcomeWithoutFailed, markWelcomeCopyNotSent, sendWelcome } from "@/lib/actions/onboarding-send";
import { checkWelcomeCopyAgain } from "@/lib/actions/welcome-schedule";
import type { WelcomeCopyRecord, WelcomePrepareData } from "@/lib/data/onboarding";
import { renderDesignEmail } from "@/lib/email-design/render";
import { formatNzDateTime } from "@/lib/nz-time";
import { PIN_HIDDEN, copyFingerprint, firstName, listNames, pinOk, recipientOptions, savedWelcomeCopy } from "@/lib/onboarding/welcome";
import { cn } from "@/lib/utils";

type Ready = Extract<WelcomePrepareData, { state: "ready" }>;
const box = "rounded-2xl border border-charcoal/10 bg-white px-5 py-4";
const field = "rounded-xl border border-charcoal/15 px-3 py-2 text-sm";
const STUCK_MS = 10 * 60 * 1000;

/** An approved or sent welcome: who got their copy, what went, and trying a failed copy again. It can't be edited. */
export function WelcomeSent({ data, now }: { data: Ready; now: string }) {
  const router = useRouter();
  const w = data.viewing!;
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [view, setView] = useState<"desktop" | "phone">("desktop");
  // Typed again only to resend the one copy that had a code. Never saved.
  const [code, setCode] = useState("");
  const [codeOk, setCodeOk] = useState(false);

  const latest = (email: string): WelcomeCopyRecord | null => {
    const mine = w.copies.filter((c) => c.email.trim().toLowerCase() === email.trim().toLowerCase());
    return mine.find((c) => c.status === "sent") ?? mine.find((c) => c.status === "sending") ?? mine[0] ?? null;
  };
  // A copy that didn't go is built again from the records as they are now, exactly as the server will build it.
  // That's what's shown, and its fingerprint goes with the request, so "send again" sends what's on screen.
  const chosen = useMemo(() => w.childIds.map((id) => data.details[id]).filter(Boolean), [w, data]);
  const allowed = useMemo(() => recipientOptions({ selected: w.childIds, contacts: data.contacts, billPayer: { name: data.family.name, email: data.family.email } }), [w, data]);
  const rows = w.recipients.map((r) => {
    const copy = latest(r.email);
    const canRetry = w.status === "approved" && (!copy || copy.status === "failed");
    const now = canRetry ? allowed.find((o) => o.key === r.key && !o.blocked) ?? null : null;
    const hadCode = w.codeRecipient === r.key;
    const build = (withCode: boolean) => (now ? savedWelcomeCopy(data, w, now, chosen, data.teachers, withCode ? PIN_HIDDEN : null) : null);
    // Shown with the code as dots when this copy carried one.
    const next = build(hadCode);
    const kept = copy ? data.stored[copy.id] ?? null : null;
    const differs = Boolean(next && now && kept && copyFingerprint(next, now.email) !== copyFingerprint(kept, now.email));
    return { r, copy, canRetry, now, hadCode, build, next, kept, differs };
  });
  const sentCount = rows.filter((x) => x.copy?.status === "sent").length;
  const anySending = rows.some((x) => x.copy?.status === "sending");
  const stuck = (c: WelcomeCopyRecord | null) => Boolean(c && c.status === "sending" && c.claimedAt && Date.parse(now) - Date.parse(c.claimedAt) > STUCK_MS);
  const [showKey, setShowKey] = useState<string | null>(null);
  const shown = rows.find((x) => x.r.key === showKey && (x.next || x.kept)) ?? rows.find((x) => x.canRetry && x.next) ?? rows.find((x) => x.kept) ?? null;
  // What "send again" would send, when it can be sent again; otherwise the copy as kept.
  const showing = shown ? (shown.canRetry && shown.next ? { kind: "next" as const, ...shown.next } : shown.kept ? { kind: "kept" as const, ...shown.kept } : null) : null;
  const html = showing ? renderDesignEmail(showing.design, { subject: showing.subject, previewText: showing.previewText, logoUrl: data.logoUrl }) : null;

  const again = (key: string, withCode: boolean, withoutCode: boolean) =>
    start(async () => {
      setError(null); setNote(null);
      const row = rows.find((x) => x.r.key === key);
      const copy = row?.build(withCode);
      if (!row?.now || !copy) { setError(`${firstName(row?.r.name ?? "This person")} can no longer be sent this welcome.`); return; }
      const res = await sendWelcome({ emailId: w.id, version: null, fingerprints: { [key]: copyFingerprint(copy, row.now.email) }, only: [key], pin: withCode ? { recipientKey: key, code } : null, withoutCode });
      setCode(""); setCodeOk(false);
      if (!res.ok) setError(res.error);
      else setNote(res.results.map((r) => (r.ok ? `Sent to ${r.name}.` : `Not sent to ${r.name}: ${r.error}`)).join(" "));
      router.refresh();
    });

  return (
    <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,27rem)_minmax(0,1fr)]" data-welcome-sent={w.status}>
      <div className="flex flex-col gap-4">
        <section className={box}>
          <h2 className="text-sm font-semibold text-charcoal" data-welcome-sent-status>
            {w.status === "sent" ? `Sent${w.sentAt ? ` ${formatNzDateTime(w.sentAt)}` : ""}` : `Partly sent: ${sentCount} of ${rows.length}`}
          </h2>
          <p className="text-xs text-charcoal/70">Welcome for {listNames(w.childIds.map((id) => data.details[id]?.name ?? "a child"))}. It can&apos;t be edited now{w.status === "sent" ? "" : "; copies that didn't go can be tried again"}.</p>
          <ul className="mt-3 flex flex-col gap-3">
            {rows.map(({ r, copy, hadCode, now: allowedNow, differs, next, kept, ...row }) => {
              const canRetry = row.canRetry && Boolean(allowedNow);
              return (
                <li key={r.key} className="border-t border-charcoal/10 pt-3 text-sm first:border-t-0 first:pt-0" data-welcome-copy={r.key} data-welcome-copy-status={copy?.status ?? "none"}>
                  <p><span className="font-medium text-charcoal">{r.name}</span><span className="text-charcoal/70"> · {r.email}</span></p>
                  <p className="text-xs text-charcoal/70">
                    {copy?.status === "sent" ? `Sent ${copy.sentAt ? formatNzDateTime(copy.sentAt) : ""}` : copy?.status === "failed" ? `Not sent: ${copy.error ?? "no reason given"}` : copy?.status === "sending" ? (stuck(copy) ? "Started sending and didn't finish." : "Sending…") : "Not sent yet"}
                    {hadCode ? " · this copy carries the sign-in code" : ""}
                  </p>
                  {(next || kept) && <button type="button" className="mt-1 text-xs text-lilac-700 underline" onClick={() => setShowKey(r.key)} data-welcome-copy-show={r.key}>Show this copy</button>}
                  {row.canRetry && !allowedNow && <p className="mt-1 text-xs text-charcoal" data-welcome-copy-blocked={r.key}>{firstName(r.name)} can no longer be sent this welcome: their contact details or access have changed since it was approved.</p>}
                  {canRetry && differs && <p className="mt-1 text-xs text-charcoal" data-welcome-copy-differs={r.key}>The family&apos;s records have changed since this was approved, so {firstName(r.name)}&apos;s copy now reads differently. Check it on the right before sending it again.</p>}
                  {copy?.status === "sending" && (w.codeRecipient ?? "").toLowerCase() !== r.email.trim().toLowerCase() && (
                    <button type="button" className="btn-secondary mt-1 min-h-[40px]" disabled={pending} data-welcome-copy-check={r.key}
                      onClick={() => start(async () => { const res = await checkWelcomeCopyAgain({ emailId: w.id, messageId: copy!.id }); setNote(res.ok ? (res.status === "sent" ? `Confirmed: ${firstName(r.name)}'s copy went.` : `Confirmed not sent. ${firstName(r.name)}'s copy can be tried again.`) : null); if (!res.ok) setError(res.error); router.refresh(); })}>Check whether it went</button>
                  )}
                  {stuck(copy) && (
                    <button type="button" className="btn-ghost mt-1 min-h-[40px]" disabled={pending} data-welcome-copy-unstick={r.key}
                      onClick={() => start(async () => { const res = await markWelcomeCopyNotSent({ emailId: w.id, messageId: copy!.id }); if (!res.ok) setError(res.error); router.refresh(); })}>Mark as not sent</button>
                  )}
                  {canRetry && !hadCode && <button type="button" className="btn-secondary mt-2 min-h-[40px]" disabled={pending} onClick={() => again(r.key, false, false)} data-welcome-copy-retry={r.key}>Send {firstName(r.name)}&apos;s copy again</button>}
                  {canRetry && hadCode && (
                    <div className="mt-2 flex flex-col gap-2" data-welcome-copy-retry-code={r.key}>
                      <p className="text-xs text-charcoal/70">The code isn&apos;t kept, so type it again to send this copy with it.</p>
                      <div className="flex flex-wrap items-end gap-2">
                        <label className="flex flex-col gap-1 text-xs">{firstName(r.name)}&apos;s 4-digit code
                          <input className={cn(field, "w-28 tracking-[0.3em]")} type="password" inputMode="numeric" autoComplete="off" maxLength={4} value={code} onChange={(e) => { setCode(e.target.value.replace(/\D/g, "").slice(0, 4)); setCodeOk(false); }} data-welcome-retry-code-input />
                        </label>
                      </div>
                      <label className="flex items-start gap-2">
                        <input type="checkbox" className="mt-0.5 h-4 w-4 accent-lilac-600" checked={codeOk} disabled={!pinOk(code)} onChange={(e) => setCodeOk(e.target.checked)} data-welcome-retry-code-confirm />
                        <span>This is {firstName(r.name)}&apos;s own code, and <strong>{r.email}</strong> is {firstName(r.name)}&apos;s own address.</span>
                      </label>
                      <div className="flex flex-wrap gap-2">
                        <button type="button" className="btn-secondary min-h-[40px]" disabled={pending || !pinOk(code) || !codeOk} onClick={() => again(r.key, true, false)} data-welcome-copy-retry={r.key}>Send again with the code</button>
                        <button type="button" className="btn-ghost min-h-[40px]" disabled={pending} onClick={() => again(r.key, false, true)} data-welcome-copy-retry-nocode={r.key}>Send without the code</button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          {w.status === "approved" && sentCount > 0 && !anySending && (
            <div className="mt-3 border-t border-charcoal/10 pt-3">
              <button type="button" className="btn-ghost min-h-[40px]" disabled={pending} data-welcome-finish
                onClick={() => start(async () => { const res = await finishWelcomeWithoutFailed(w.id); if (!res.ok) setError(res.error); router.refresh(); })}>Finish without the copies that didn&apos;t go</button>
            </div>
          )}
          {error && <p role="alert" className="mt-2 text-sm text-charcoal" data-welcome-sent-error>{error}</p>}
          {note && <p role="status" className="mt-2 text-sm text-charcoal" data-welcome-sent-note>{note}</p>}
        </section>
        <p className="text-xs text-charcoal/60"><Link href={`/finances/clients/${data.family.id}`} className="text-lilac-700 hover:underline">{data.family.name}&apos;s family account</Link></p>
      </div>

      <section className={cn(box, "flex flex-col gap-3 xl:sticky xl:top-4")} data-welcome-sent-preview>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-charcoal">{showing ? showing.subject : "Nothing sent yet"}</h2>
          <div className="flex rounded-xl border border-charcoal/15 p-0.5 text-sm">
            {(["desktop", "phone"] as const).map((v) => (
              <button key={v} type="button" className={cn("rounded-lg px-3 py-1", view === v ? "bg-charcoal text-white" : "text-charcoal")} onClick={() => setView(v)}>{v === "desktop" ? "Desktop" : "Phone"}</button>
            ))}
          </div>
        </div>
        {html && shown && showing ? (
          <>
            <p className="text-center text-xs text-charcoal/70" data-welcome-sent-label={showing.kind}>
              <span className="font-semibold uppercase tracking-wider text-charcoal">{showing.kind === "next" ? "Not sent yet" : "As kept"}</span> · {shown.r.name}&apos;s copy
              {showing.kind === "next" ? " · this is what Send again will send" : ""}
              {shown.hadCode ? (showing.kind === "next" ? " · the sign-in code shows as dots here" : " · the sign-in code isn't kept, so it shows as dots") : ""}
            </p>
            <iframe title={showing.kind === "next" ? "Welcome email to send again" : "Welcome email as sent"} srcDoc={html} className={cn("mx-auto h-[calc(100vh-13rem)] min-h-[34rem] rounded-xl border border-charcoal/10 bg-white", view === "phone" ? "w-[390px] max-w-full" : "w-full")} data-welcome-sent-iframe />
          </>
        ) : (
          <p className="text-sm text-charcoal/70">No copy has been kept yet.</p>
        )}
      </section>
    </div>
  );
}
