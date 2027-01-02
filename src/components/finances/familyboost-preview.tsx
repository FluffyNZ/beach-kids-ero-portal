"use client";

// "Preview email": the FamilyBoost email exactly as it would be sent, and the
// PDF that goes with it. Used on Fees → FamilyBoost and Email → Templates.
// Looking never sends anything; a test is a separate button, to your own
// team's addresses only, and says it's a test.

import { useEffect, useState } from "react";
import { Modal } from "@/components/staff-update/dialog";
import { previewFamilyBoostEmail, sendFamilyBoostTest, type FamilyBoostPreview } from "@/lib/actions/familyboost";
import type { FamilyBoostExample } from "@/lib/familyboost/documents";
import { listFamilyTestAddresses } from "@/lib/actions/family-comms";
import { cn } from "@/lib/utils";

const EXAMPLES: Array<[FamilyBoostExample, string]> = [["standard", "Example family"], ["generic", "Example with no first name"], ["older", "Example for an older quarter"], ["correction", "Example correction"]];
type View = "desktop" | "phone" | "text";
const VIEWS: Array<[View, string]> = [["desktop", "Computer"], ["phone", "Phone"], ["text", "Plain text"]];

export function FamilyBoostEmailPreview({ quarterKey, families = [], initialFamily, onClose }: { quarterKey?: string; families?: Array<{ id: string; label: string }>; initialFamily?: string; onClose: () => void }) {
  const [pick, setPick] = useState(initialFamily ? `f:${initialFamily}` : "e:standard");
  const [view, setView] = useState<View>("desktop");
  const [shown, setShown] = useState<FamilyBoostPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const family = pick.startsWith("f:") ? pick.slice(2) : null;
  const example = (family ? "standard" : pick.slice(2)) as FamilyBoostExample;

  useEffect(() => {
    let on = true;
    setShown(null);
    setError(null);
    previewFamilyBoostEmail({ quarterKey, billPayerId: family ?? undefined, example })
      .then((r) => { if (on) { if (r.ok) setShown(r.preview); else setError(r.error); } })
      .catch(() => { if (on) setError("The preview didn't load. Close it and try again."); });
    return () => { on = false; };
  }, [quarterKey, family, example]);

  return (
    <Modal open onClose={onClose} title="Preview email" size="lg">
      <div className="flex flex-col gap-4" data-fb-email-preview>
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex min-w-[12rem] flex-1 flex-col gap-1 text-xs text-charcoal/80">
            Show it for
            <select className="input min-h-[44px] md:min-h-0" value={pick} onChange={(e) => setPick(e.target.value)} data-fb-preview-for>
              <optgroup label="Made-up examples">
                {EXAMPLES.map(([k, l]) => <option key={k} value={`e:${k}`}>{l}</option>)}
              </optgroup>
              {families.length > 0 && (
                <optgroup label="Families this quarter">
                  {families.map((f) => <option key={f.id} value={`f:${f.id}`}>{f.label}</option>)}
                </optgroup>
              )}
            </select>
          </label>
          <div role="group" aria-label="View as" className="flex rounded-xl border border-charcoal/15 p-0.5">
            {VIEWS.map(([k, l]) => (
              <button key={k} type="button" aria-pressed={view === k} onClick={() => setView(k)} className={cn("min-h-[40px] rounded-[10px] px-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal md:min-h-[34px]", view === k ? "bg-lilac-100 text-charcoal" : "text-charcoal/70 hover:bg-lilac-50")} data-fb-preview-view={k}>
                {l}
              </button>
            ))}
          </div>
        </div>
        {error ? (
          <p role="alert" className="rounded-xl bg-status-actionBg px-3 py-2 text-sm text-charcoal">{error}</p>
        ) : !shown ? (
          <p className="py-10 text-center text-sm text-charcoal/70" role="status">Getting the email ready…</p>
        ) : (
          <>
            <dl className="grid grid-cols-[5.5rem_1fr] gap-x-3 gap-y-1.5 text-sm" data-fb-preview-facts>
              <dt className="text-charcoal/70">Subject</dt>
              <dd className="font-medium text-charcoal" data-fb-preview-subject>{shown.subject}</dd>
              <dt className="text-charcoal/70">Inbox line</dt>
              <dd className="text-charcoal">{shown.preheader}</dd>
              <dt className="text-charcoal/70">To</dt>
              <dd className="break-words text-charcoal" data-fb-preview-to>{family ? shown.to ?? "No email address, so this one is PDF only" : "No one. This is a made-up family."}</dd>
              <dt className="text-charcoal/70">Attached</dt>
              <dd className="break-words text-charcoal">
                <a href={shown.pdfHref} target="_blank" rel="noreferrer" className="font-medium text-lilac-700 underline" data-fb-preview-pdf>{shown.filename}</a>
                <span className="block text-xs text-charcoal/70">{shown.label}</span>
              </dd>
            </dl>
            {view === "text" ? (
              <pre className="max-h-[52vh] overflow-auto whitespace-pre-wrap break-words rounded-xl border border-charcoal/15 bg-canvas p-4 font-sans text-sm text-charcoal" data-fb-preview-text>{shown.text}</pre>
            ) : (
              <div className="rounded-xl border border-charcoal/15 bg-canvas">
                <iframe title="The email as the family sees it" sandbox="allow-popups" srcDoc={shown.html.replace("<head>", '<head><base target="_blank">')} className={cn("mx-auto block h-[52vh] w-full rounded-xl", view === "phone" && "max-w-[375px]")} data-fb-preview-html />
              </div>
            )}
          </>
        )}
        <FamilyBoostTest quarterKey={quarterKey} family={family} example={example} />
      </div>
    </Modal>
  );
}

/** One test copy to an authorised address on your own team. */
export function FamilyBoostTest({ quarterKey, family, example = "standard" }: { quarterKey?: string; family: string | null; example?: FamilyBoostExample }) {
  const [addresses, setAddresses] = useState<string[] | null>(null);
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    let on = true;
    listFamilyTestAddresses().then((a) => { if (on) { setAddresses(a); setTo(a[0] ?? ""); } }).catch(() => on && setAddresses([]));
    return () => { on = false; };
  }, []);
  useEffect(() => setSaid(null), [family, example]);
  async function go() {
    if (busy || !to) return;
    setBusy(true);
    setSaid(null);
    const r = await sendFamilyBoostTest(quarterKey ?? "", family, to, example).catch(() => ({ success: false as const, error: "The test didn't go. Try again in a minute." }));
    setBusy(false);
    setSaid(r.success ? { ok: true, text: `Test sent to ${r.to}, marked [Test]. Nothing went to any family.` } : { ok: false, text: r.error });
  }
  return (
    <div className="flex flex-col gap-2 border-t border-charcoal/10 pt-4" data-fb-test-box>
      <p className="text-sm text-charcoal/80">To see it in a real inbox, send a test to one of your own team&apos;s addresses. It&apos;s marked [Test].</p>
      {addresses && !addresses.length ? (
        <p className="text-sm text-charcoal/70">There are no authorised test addresses yet.</p>
      ) : (
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex min-w-[12rem] flex-1 flex-col gap-1 text-xs text-charcoal/80">
            Send a test to
            <select className="input min-h-[44px] md:min-h-0" value={to} onChange={(e) => setTo(e.target.value)} data-fb-test-to>
              {(addresses ?? []).map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          </label>
          <button type="button" className="btn-secondary min-h-[44px] md:min-h-0" disabled={busy || !to} onClick={go} data-fb-test>
            {busy ? "Sending…" : "Send test"}
          </button>
        </div>
      )}
      {said && <p role={said.ok ? "status" : "alert"} className={cn("rounded-xl px-3 py-2 text-sm text-charcoal", said.ok ? "bg-status-readyBg" : "bg-status-actionBg")} data-fb-test-said>{said.text}</p>}
    </div>
  );
}
