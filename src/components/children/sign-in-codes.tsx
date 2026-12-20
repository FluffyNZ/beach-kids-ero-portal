"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { importSignInCodes, revealSignInCode, reviewSignInCodes, revokeSignInCode, setSignInCode, type Review, type ReviewRow } from "@/lib/actions/sign-in-codes";
import type { CodeAdult } from "@/lib/data/sign-in-codes";
import { cn } from "@/lib/utils";

const box = "rounded-2xl border border-charcoal/10 bg-white";
const field = "rounded-xl border border-charcoal/15 px-3 py-2 text-sm";
const DOTS = "••••";
const KIND_LABEL: Record<string, string> = { new: "New code", change: "Replaces current code", same: "Already their code", conflict: "Choose a code", problem: "Can't import", unmatched: "No match", blank: "No code" };
const KIND_TONE: Record<string, string> = { new: "bg-status-readyBg", change: "bg-status-attentionBg", same: "bg-charcoal/5", conflict: "bg-status-attentionBg", problem: "bg-status-actionBg", unmatched: "bg-status-actionBg", blank: "bg-charcoal/5" };
const when = (iso: string) => { try { return new Date(iso).toLocaleDateString("en-NZ", { day: "numeric", month: "short", year: "numeric" }); } catch { return ""; } };

/** Four digits shown for 30 seconds, then hidden again. */
function useReveal() {
  const [shown, setShown] = useState<Record<string, string>>({});
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  useEffect(() => () => Object.values(timers.current).forEach(clearTimeout), []);
  const show = (key: string, code: string) => {
    setShown((s) => ({ ...s, [key]: code }));
    clearTimeout(timers.current[key]);
    timers.current[key] = setTimeout(() => setShown((s) => { const n = { ...s }; delete n[key]; return n; }), 30_000);
  };
  const hide = (key: string) => setShown((s) => { const n = { ...s }; delete n[key]; return n; });
  return { shown, show, hide };
}

function ImportPanel() {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const [choose, setChoose] = useState<Record<string, string>>({});
  const [skip, setSkip] = useState<Set<number>>(new Set());
  const [note, setNote] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const reveal = useReveal();

  const check = () => start(async () => {
    setNote(null); setReview(null); setChoose({}); setSkip(new Set());
    if (!file) return;
    const fd = new FormData(); fd.set("file", file);
    setReview(await reviewSignInCodes(fd));
  });
  const rows = review?.ok ? review.rows : [];
  const counts = useMemo(() => rows.reduce<Record<string, number>>((m, r) => ({ ...m, [r.kind]: (m[r.kind] ?? 0) + 1 }), {}), [rows]);
  const importable = rows.filter((r) => (r.kind === "new" || r.kind === "change") && !skip.has(r.row)).length
    + (review?.ok ? review.conflicts.filter((c) => choose[c.personKey]).reduce((n, c) => n + c.options.reduce((m, o) => m + o.rows.length, 0), 0) : 0);
  const doImport = () => start(async () => {
    if (!file) return;
    const fd = new FormData(); fd.set("file", file); fd.set("choices", JSON.stringify({ choose, skip: Array.from(skip) }));
    const res = await importSignInCodes(fd);
    if (!res.ok) { setNote(res.error); return; }
    setNote(`Imported: ${res.changed} ${res.changed === 1 ? "person's code" : "people's codes"} saved, encrypted.${res.skipped ? ` ${res.skipped} ${res.skipped === 1 ? "row was" : "rows were"} left out.` : ""}`);
    setReview(null); setFile(null); setChoose({}); if (fileRef.current) fileRef.current.value = "";
    router.refresh();
  });

  return (
    <section className={cn(box, "px-5 py-4")} data-codes-import>
      <h2 className="text-sm font-semibold text-charcoal">Import codes</h2>
      <p className="mt-1 text-sm text-charcoal/70">Choose the Children Contacts report with the Pin column (PDF), or a CSV with Child, Contact and Pin columns. It&apos;s checked first and nothing is saved until you press Import. The file isn&apos;t kept.</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input ref={fileRef} type="file" accept=".pdf,.csv,application/pdf,text/csv" className="text-sm" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setReview(null); setNote(null); }} data-codes-file />
        <button type="button" className="btn-secondary min-h-[40px]" disabled={!file || pending} onClick={check} data-codes-check>{pending && !review ? "Checking…" : "Check the file"}</button>
      </div>
      {review && !review.ok && <p role="alert" className="mt-3 text-sm text-charcoal" data-codes-error>{review.error}</p>}
      {review?.ok && (
        <div className="mt-4 flex flex-col gap-4" data-codes-review>
          <p className="text-sm text-charcoal" data-codes-summary>
            {review.total} {review.total === 1 ? "row" : "rows"}. {["new", "change", "same", "conflict", "blank", "unmatched", "problem"].filter((k) => counts[k]).map((k) => `${KIND_LABEL[k]}: ${counts[k]}`).join(" · ")}
          </p>
          {review.conflicts.length > 0 && (
            <div className="rounded-xl bg-[#fdf0dc] px-4 py-3 text-sm text-charcoal" data-codes-conflicts>
              <p className="font-semibold">These people have two different codes in the file. Choose the one they use.</p>
              <ul className="mt-2 flex flex-col gap-3">
                {review.conflicts.map((c) => (
                  <li key={c.personKey} data-codes-conflict={c.personKey}>
                    <p className="font-medium">{c.contact}</p>
                    <div className="mt-1 flex flex-wrap gap-2">
                      {c.options.map((o, i) => {
                        const k = `${c.personKey}:${i}`;
                        return (
                          <label key={k} className={cn("flex items-center gap-2 rounded-xl border px-3 py-2", choose[c.personKey] === o.code ? "border-charcoal bg-white" : "border-charcoal/15 bg-white/60")}>
                            <input type="radio" name={`pick-${c.personKey}`} checked={choose[c.personKey] === o.code} onChange={() => setChoose({ ...choose, [c.personKey]: o.code })} data-codes-pick={i} />
                            <span className="font-mono text-base tracking-[0.3em]" data-codes-option={i}>{reveal.shown[k] ?? DOTS}</span>
                            <span className="text-xs text-charcoal/70">for {o.children.join(", ")}</span>
                            <button type="button" className="btn-ghost min-h-[32px] px-2 text-xs" onClick={(e) => { e.preventDefault(); reveal.shown[k] ? reveal.hide(k) : reveal.show(k, o.code); }} data-codes-option-show={i}>{reveal.shown[k] ? "Hide" : "Show"}</button>
                          </label>
                        );
                      })}
                      <label className={cn("flex items-center gap-2 rounded-xl border px-3 py-2 text-sm", !choose[c.personKey] ? "border-charcoal bg-white" : "border-charcoal/15 bg-white/60")}>
                        <input type="radio" name={`pick-${c.personKey}`} checked={!choose[c.personKey]} onChange={() => { const n = { ...choose }; delete n[c.personKey]; setChoose(n); }} data-codes-pick="none" />
                        Leave out for now
                      </label>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="max-h-[28rem] overflow-auto rounded-xl border border-charcoal/10">
            <table className="w-full text-left text-sm" data-codes-rows>
              <thead className="sticky top-0 bg-[#f5f3ee] text-xs text-charcoal/70"><tr><th className="px-3 py-2">Import</th><th className="px-3 py-2">Child</th><th className="px-3 py-2">Contact</th><th className="px-3 py-2">Code</th><th className="px-3 py-2">What happens</th></tr></thead>
              <tbody className="divide-y divide-charcoal/10">
                {rows.map((r: ReviewRow) => {
                  const can = r.kind === "new" || r.kind === "change";
                  return (
                    <tr key={r.row} data-codes-row={r.row} data-codes-kind={r.kind}>
                      <td className="px-3 py-1.5">{can ? <input type="checkbox" className="h-4 w-4 accent-lilac-600" checked={!skip.has(r.row)} onChange={(e) => { const n = new Set(skip); e.target.checked ? n.delete(r.row) : n.add(r.row); setSkip(n); }} aria-label={`Import ${r.contact}'s code`} /> : null}</td>
                      <td className="px-3 py-1.5">{r.child}</td>
                      <td className="px-3 py-1.5">{r.contact}</td>
                      <td className="px-3 py-1.5 font-mono tracking-[0.2em] text-charcoal/70">{r.hasCode ? DOTS : "—"}</td>
                      <td className="px-3 py-1.5"><span className={cn("rounded-md px-1.5 py-0.5 text-xs", KIND_TONE[r.kind])}>{KIND_LABEL[r.kind]}</span>{r.note && r.note !== KIND_LABEL[r.kind] ? <span className="ml-1.5 text-xs text-charcoal/70">{r.note}</span> : null}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn-primary min-h-[44px]" disabled={pending || importable === 0} onClick={doImport} data-codes-import-go>{pending ? "Importing…" : `Import ${importable} ${importable === 1 ? "row" : "rows"}`}</button>
            <span className="text-xs text-charcoal/70">Rows marked No match, No code or Can&apos;t import are left out. Codes are saved encrypted and can be changed later.</span>
          </div>
        </div>
      )}
      {note && <p role="status" className="mt-3 text-sm text-charcoal" data-codes-note>{note}</p>}
    </section>
  );
}

function AdultRow({ a }: { a: CodeAdult }) {
  const router = useRouter();
  const [mode, setMode] = useState<"none" | "edit" | "revoke">("none");
  const [value, setValue] = useState("");
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const reveal = useReveal();
  const shown = reveal.shown[a.key];
  return (
    <li className="flex flex-col gap-2 px-5 py-3" data-codes-adult={a.key} data-codes-has={a.code ? "yes" : "no"}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[0.9375rem] font-medium text-charcoal">{a.name}</p>
          <p className="text-xs text-charcoal/70">{a.children.map((c) => `${c.name}${c.relationship ? ` (${c.relationship})` : ""}`).join(", ")}{a.guardian ? " · Parent or guardian" : ""}{a.restricted ? " · No access" : !a.canCollect ? " · Not allowed to collect" : ""}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {a.restricted ? (
            <span className="rounded-md bg-status-actionBg px-2 py-1 text-xs" data-codes-restricted>No access: no code</span>
          ) : a.code ? (
            <>
              <span className="font-mono text-base tracking-[0.3em]" data-codes-shown>{shown ?? DOTS}</span>
              <span className="text-xs text-charcoal/60">set {when(a.code.setAt)}</span>
              <button type="button" className="btn-ghost min-h-[36px] px-2 text-sm" disabled={pending} data-codes-show
                onClick={() => shown ? reveal.hide(a.key) : start(async () => { setMsg(null); const r = await revealSignInCode(a.personId!, "Viewed on the Sign-in codes page"); if (!r.ok) setMsg(r.error); else if (r.code) reveal.show(a.key, r.code); })}>{shown ? "Hide" : "Show"}</button>
              <button type="button" className="btn-ghost min-h-[36px] px-2 text-sm" onClick={() => { setMode(mode === "edit" ? "none" : "edit"); setValue(""); setMsg(null); }} data-codes-change>Change</button>
              <button type="button" className="btn-ghost min-h-[36px] px-2 text-sm" onClick={() => { setMode(mode === "revoke" ? "none" : "revoke"); setReason(""); setMsg(null); }} data-codes-stop>Stop code</button>
              <Link href={`/children/contacts/sign-in-codes/email?person=${a.personId}`} className="btn-ghost min-h-[36px] px-2 text-sm" data-codes-email>Email their code</Link>
            </>
          ) : (
            <button type="button" className="btn-secondary min-h-[36px] px-3 text-sm" onClick={() => { setMode(mode === "edit" ? "none" : "edit"); setValue(""); setMsg(null); }} data-codes-add>Add code</button>
          )}
        </div>
      </div>
      {mode === "edit" && (
        <div className="flex flex-wrap items-center gap-2" data-codes-edit>
          <input className={cn(field, "w-28 font-mono tracking-[0.3em]")} inputMode="numeric" autoComplete="off" maxLength={4} placeholder="0000" value={value} onChange={(e) => setValue(e.target.value.replace(/\D/g, "").slice(0, 4))} data-codes-input aria-label={`New sign-in code for ${a.name}`} />
          <button type="button" className="btn-primary min-h-[40px]" disabled={pending || !/^\d{4}$/.test(value)} data-codes-save
            onClick={() => start(async () => { const r = await setSignInCode(a.contactId, value); setValue(""); if (!r.ok) setMsg(r.error); else { setMode("none"); setMsg("Saved."); router.refresh(); } })}>Save</button>
          <span className="text-xs text-charcoal/60">Four digits. A leading zero is kept. {a.children.length > 1 ? `Used for all ${a.children.length} children.` : ""}</span>
        </div>
      )}
      {mode === "revoke" && (
        <div className="flex flex-wrap items-center gap-2" data-codes-revoke>
          <input className={cn(field, "min-w-[14rem] flex-1")} placeholder="Why? For example: no longer collecting" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} data-codes-reason />
          <button type="button" className="btn-primary min-h-[40px]" disabled={pending || !reason.trim()} data-codes-stop-go
            onClick={() => start(async () => { const r = await revokeSignInCode(a.personId!, reason); if (!r.ok) setMsg(r.error); else { setMode("none"); setMsg("Code stopped. It's kept in the history."); router.refresh(); } })}>Stop this code</button>
        </div>
      )}
      {msg && <p role="status" className="text-xs text-charcoal" data-codes-msg>{msg}</p>}
    </li>
  );
}

export function SignInCodes({ adults }: { adults: CodeAdult[] }) {
  const [q, setQ] = useState("");
  const [show, setShow] = useState<"all" | "missing" | "set">("all");
  const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const list = adults.filter((a) => (show === "all" || (show === "set" ? Boolean(a.code) : !a.code && !a.restricted && a.canCollect)) && (!q.trim() || fold([a.name, ...a.children.map((c) => c.name)].join(" ")).includes(fold(q.trim()))));
  const withCode = adults.filter((a) => a.code).length;
  const missing = adults.filter((a) => !a.code && !a.restricted && a.canCollect).length;
  return (
    <div className="flex flex-col gap-5" data-codes-page>
      <ImportPanel />
      <section className={box}>
        <div className="flex flex-wrap items-end justify-between gap-3 px-5 pb-3 pt-4">
          <div>
            <h2 className="text-sm font-semibold text-charcoal">Adults on current children&apos;s contacts</h2>
            <p className="text-sm text-charcoal/70" data-codes-counts>{withCode} with a code · {missing} allowed to collect without one</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input type="search" className={field} placeholder="Search a name" value={q} onChange={(e) => setQ(e.target.value)} data-codes-search />
            <select className={field} value={show} onChange={(e) => setShow(e.target.value as any)} data-codes-filter>
              <option value="all">Everyone</option><option value="missing">Can collect, no code</option><option value="set">Has a code</option>
            </select>
          </div>
        </div>
        <ul className="divide-y divide-charcoal/10 border-t border-charcoal/10">{list.map((a) => <AdultRow key={a.key} a={a} />)}</ul>
        {list.length === 0 && <p className="border-t border-charcoal/10 px-5 py-3 text-sm text-charcoal/70">Nobody matches.</p>}
      </section>
      <p className="text-xs text-charcoal/60">Admin logins only. Codes are stored encrypted. Every Show is recorded with who and when, and a stopped or changed code is kept in the history.</p>
    </div>
  );
}
