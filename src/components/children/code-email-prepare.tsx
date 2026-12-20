"use client";

import { useState, useTransition } from "react";
import { sendSignInCodeEmail, sendSignInCodeTest } from "@/lib/actions/sign-in-code-email";
import { cn } from "@/lib/utils";

const box = "rounded-2xl border border-charcoal/10 bg-white px-5 py-4";

export function CodeEmailPrepare(props: { personId: string; name: string; email: string | null; childNames: string; problems: string[]; html: string; subject: string; testAddresses: string[] }) {
  const [confirmed, setConfirmed] = useState(false);
  const [testTo, setTestTo] = useState(props.testAddresses[0] ?? "");
  const [msg, setMsg] = useState<{ text: string; error: boolean } | null>(null);
  const [sent, setSent] = useState(false);
  const [pending, start] = useTransition();
  const blocked = props.problems.length > 0;
  return (
    <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]" data-code-email>
      <div className="flex flex-col gap-4">
        <section className={box}>
          <h2 className="text-sm font-semibold text-charcoal">Who it goes to</h2>
          <p className="mt-1 text-sm text-charcoal">{props.name} · {props.email ?? "no email address"}</p>
          {props.childNames && <p className="text-xs text-charcoal/70">For signing {props.childNames} in and out.</p>}
          {blocked ? (
            <ul className="mt-3 flex flex-col gap-1 rounded-xl bg-status-actionBg px-3 py-2 text-sm text-charcoal" data-code-email-problems>
              {props.problems.map((p) => <li key={p}>● {p}</li>)}
            </ul>
          ) : (
            <label className="mt-3 flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-0.5 h-4 w-4 accent-lilac-600" checked={confirmed} disabled={sent} onChange={(e) => setConfirmed(e.target.checked)} data-code-email-confirm />
              <span><strong>{props.email}</strong> is {props.name}&apos;s own address, and the code goes to nobody else.</span>
            </label>
          )}
          <p className="mt-2 text-xs text-charcoal/70">The code is read only when you send. It&apos;s never shown here, never in a test, and the saved copy in the email history shows dots. It sends straight away; it isn&apos;t scheduled.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="btn-primary min-h-[44px]" disabled={pending || blocked || !confirmed || sent} data-code-email-send
              onClick={() => start(async () => { setMsg(null); const r = await sendSignInCodeEmail({ personId: props.personId, confirmedEmail: props.email ?? "" }); setMsg(r.ok ? { text: r.note, error: false } : { text: r.error, error: true }); if (r.ok) setSent(true); })}>
              {pending ? "Sending…" : sent ? "Sent" : "Send code email"}
            </button>
          </div>
          {msg && <p role={msg.error ? "alert" : "status"} className={cn("mt-2 text-sm", msg.error ? "text-charcoal" : "text-charcoal/80")} data-code-email-msg>{msg.text}</p>}
        </section>
      </div>
      <section className={cn(box, "flex flex-col gap-3")}>
        <p className="text-xs text-charcoal/70">Preview · Subject: <span data-code-email-subject>{props.subject}</span> · the code shows as dots</p>
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-[#f5f3ee] px-3 py-2">
          <button type="button" className="btn-secondary min-h-[40px]" disabled={pending || !testTo} data-code-email-test
            onClick={() => start(async () => { setMsg(null); const r = await sendSignInCodeTest({ personId: props.personId, to: testTo }); setMsg(r.ok ? { text: r.note, error: false } : { text: r.error, error: true }); })}>Send test to</button>
          <select className="rounded-xl border border-charcoal/15 bg-white px-2 py-1.5 text-sm" value={testTo} onChange={(e) => setTestTo(e.target.value)} data-code-email-test-to>
            {props.testAddresses.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
        </div>
        <iframe title="Email preview" className="h-[640px] w-full rounded-xl border border-charcoal/10 bg-white" srcDoc={props.html} sandbox="" data-code-email-iframe />
      </section>
    </div>
  );
}
