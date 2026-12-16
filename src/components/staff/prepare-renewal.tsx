"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { prepareRenewal } from "@/lib/actions/certificate-renewals";
import { fmtDate } from "@/lib/finance-format";
import { Panel } from "@/components/ui/panel";

type Endorser = { staffId: string; name: string; registration: string; email: string };
type Props = {
  teacher: { staffId: string; name: string; email: string; expiry: string; category: string };
  options: Endorser[];
  funded: boolean;
  selectedId?: string;
};

export function PrepareRenewal({ teacher, options, selectedId, funded }: Props) {
  const router = useRouter();
  const [choice, setChoice] = useState(options.find(o => o.staffId === selectedId)?.staffId ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const selected = options.find(o => o.staffId === choice);
  const input = "mt-1 block w-full rounded-lg border border-charcoal/20 px-3 py-2 text-base font-normal text-charcoal";
  return (
    <div className="mx-auto max-w-2xl">
      <Panel title="Practising certificate reminder" description={teacher.name + " · " + (teacher.category ? teacher.category + " · " : "") + "Expires " + fmtDate(teacher.expiry)}>
        <form className="space-y-5 p-5 text-sm text-charcoal" onSubmit={async event => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const field = (k: string) => String(data.get(k) ?? "").trim();
          setError("");
          setBusy(true);
          try {
            const result = await prepareRenewal({
              staffId: teacher.staffId, expiry: teacher.expiry, firstName: field("firstName"),
              endorser: choice ? { staffId: choice, name: field("name"), registration: field("registration"), email: field("email") } : null,
            });
            if ("id" in result) { router.push("/email/design?draftId=" + result.id); return; }
            setError(result.error);
          } catch { setError("Couldn’t open the draft. Please try again."); }
          setBusy(false);
        }}>
          <div className="break-words rounded-xl bg-lilac-50 px-4 py-3"><strong>To:</strong> {teacher.name} · {teacher.email}</div>
          <label className="block font-medium">Name for the greeting
            <input name="firstName" className={input} defaultValue={teacher.name.trim().split(/\s+/)[0]} maxLength={60} required />
          </label>
          <div>
            <label className="block font-medium">Who will endorse this application?
              <select className={input} value={choice} onChange={e => setChoice(e.target.value)}>
                <option value="">Ask the teacher to check with the centre manager</option>
                {options.map(o => <option key={o.staffId} value={o.staffId}>{o.name}</option>)}
                <option value="external">Enter someone else’s details</option>
              </select>
            </label>
            <p className="mt-1 text-charcoal/70">Choose the appropriate professional leader. They can’t be a relative or close friend.</p>
          </div>
          {choice && <fieldset key={choice} className="space-y-3 rounded-xl border border-charcoal/10 p-4">
            <legend className="px-1 font-semibold">Endorser details for My Rawa</legend>
            <label className="block font-medium">Full registered name<input className={input} name="name" maxLength={100} required defaultValue={selected?.name} /></label>
            <label className="block font-medium">Registration number<input className={input} name="registration" inputMode="numeric" pattern="[0-9]{3,10}" required defaultValue={selected?.registration} /></label>
            <label className="block font-medium">Email address<input className={input} name="email" type="email" required defaultValue={selected?.email} /></label>
            <p className="text-charcoal/70">These details appear in the message. The endorser won’t receive a copy.</p>
          </fieldset>}
          <p className="text-charcoal/70">{funded
            ? "The email explains that the Government covers the standard renewal fee and levy. Late fees aren’t covered."
            : "The email links to the Teaching Council’s current fees and levies."} You can send yourself a test before approving. No PDF is attached.</p>
          {error && <p role="alert" className="text-status-action">{error}</p>}
          <button disabled={busy} className="btn-primary" type="submit">{busy ? "Opening…" : "Open draft"}</button>
        </form>
      </Panel>
    </div>
  );
}
