"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { endGrowthAccess, grantGrowthAccess } from "@/lib/actions/growth";
import { CAPABILITIES, CAPABILITY_LABEL } from "@/lib/growth/constants";
import type { AccountView, StaffOption } from "@/lib/accounts";
import type { GrantView } from "@/lib/data/growth";

/** Settings → Users & access → Professional growth (admin). Who can add work
 * for, coach, mentor or review which staff members. Each assignment is
 * deliberate and can be ended; nothing is worked out from a role or title. */
export function GrowthAccessPanel({ accounts, staff, grants, ready }: { accounts: AccountView[]; staff: StaffOption[]; grants: GrantView[]; ready: boolean }) {
  const router = useRouter();
  const logins = accounts.filter((a) => a.active);
  const [profileId, setProfileId] = useState("");
  const [staffIds, setStaffIds] = useState<string[]>([]);
  const [caps, setCaps] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [ending, setEnding] = useState<string | null>(null);
  const chosen = logins.find((a) => a.id === profileId) ?? null;
  const current = staff.filter((s) => s.current && s.id !== chosen?.staffId);
  const byLogin = new Map<string, GrantView[]>();
  for (const g of grants) byLogin.set(g.profileId, [...(byLogin.get(g.profileId) ?? []), g]);

  if (!ready) {
    return <p className="card p-4 text-sm text-charcoal/70" data-growth-access-setup>Professional growth access needs the 0156 database update. Logins and roles above work as before.</p>;
  }

  return (
    <section className="card flex flex-col gap-4 p-4 sm:p-5" aria-labelledby="growth-access" data-growth-access>
      <div>
        <h3 id="growth-access" className="text-base font-semibold text-charcoal">Professional growth</h3>
        <p className="text-sm text-charcoal/70">Give a login access to selected staff members&apos; growth cycles. It never includes pay, HR or safety checking records, and nobody can be assigned to their own cycle. Confirm a reviewer&apos;s eligibility and any conflicts outside Earlydesk.</p>
      </div>
      {logins.some((a) => byLogin.has(a.id)) && (
        <ul className="flex flex-col gap-3" data-growth-grants>
          {logins.filter((a) => byLogin.has(a.id)).map((a) => (
            <li key={a.id} className="rounded-xl border border-charcoal/10 p-3" data-grant-login={a.id}>
              <p className="font-semibold text-charcoal">{a.name}</p>
              <ul className="mt-1 flex flex-col gap-1 text-sm">
                {(byLogin.get(a.id) ?? []).sort((x, y) => x.staffName.localeCompare(y.staffName) || x.capability.localeCompare(y.capability)).map((g) => (
                  <li key={g.id} className="flex flex-wrap items-center justify-between gap-2" data-grant={`${g.staffName}:${g.capability}`}>
                    <span>{CAPABILITY_LABEL[g.capability]} · {g.staffName}</span>
                    {ending === g.id ? (
                      <span className="flex items-center gap-2">
                        <span className="text-charcoal/70">End it? Their replies stay; they lose access to anything shared with them for this person.</span>
                        <button type="button" className="btn-danger px-3 py-1 text-xs" onClick={async () => { const r = await endGrowthAccess(g.id); setEnding(null); if (!r.ok) return setError(r.error); router.refresh(); }} data-grant-end-confirm>End</button>
                        <button type="button" className="btn-ghost px-3 py-1 text-xs" onClick={() => setEnding(null)}>Keep</button>
                      </span>
                    ) : (
                      <button type="button" className="text-xs font-semibold text-lilac-700 hover:underline" onClick={() => setEnding(g.id)} data-grant-end>End access</button>
                    )}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
      <form
        className="flex flex-col gap-3 border-t border-charcoal/10 pt-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setError(null);
          setNotice(null);
          setBusy(true);
          const r = await grantGrowthAccess(profileId, staffIds, caps);
          setBusy(false);
          if (!r.ok) return setError(r.error);
          setNotice(r.added ? `Access given (${r.added}).` : "They already had that access.");
          setStaffIds([]);
          setCaps([]);
          router.refresh();
        }}
        data-grant-form
      >
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-charcoal">Login</span>
          <select className="input min-h-[44px]" value={profileId} onChange={(e) => { setProfileId(e.target.value); setStaffIds([]); }} data-grant-profile>
            <option value="">Choose a login…</option>
            {logins.map((a) => <option key={a.id} value={a.id}>{a.name}{a.staffName ? ` (${a.staffName})` : ""}</option>)}
          </select>
        </label>
        {chosen && (
          <>
            <fieldset>
              <legend className="mb-1.5 text-sm font-medium text-charcoal">What they can do</legend>
              <div className="flex flex-col gap-1.5">
                {CAPABILITIES.map((c) => (
                  <label key={c.key} className="flex items-start gap-2.5 text-sm">
                    <input type="checkbox" className="mt-0.5 h-4 w-4 accent-lilac-700" checked={caps.includes(c.key)} onChange={(e) => setCaps(e.target.checked ? [...caps, c.key] : caps.filter((x) => x !== c.key))} data-grant-cap={c.key} />
                    <span><span className="font-medium">{c.label}</span> — {c.detail}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend className="mb-1.5 text-sm font-medium text-charcoal">For these staff members</legend>
              <div className="grid max-h-56 grid-cols-1 gap-1 overflow-y-auto rounded-xl border border-charcoal/10 p-2 sm:grid-cols-2">
                {current.map((s) => (
                  <label key={s.id} className="flex min-h-[36px] items-center gap-2 text-sm">
                    <input type="checkbox" className="h-4 w-4 accent-lilac-700" checked={staffIds.includes(s.id)} onChange={(e) => setStaffIds(e.target.checked ? [...staffIds, s.id] : staffIds.filter((x) => x !== s.id))} data-grant-staff={s.id} />
                    {s.name}
                  </label>
                ))}
              </div>
              {chosen.staffName && <p className="mt-1 text-xs text-charcoal/60">{chosen.staffName} isn&apos;t listed: nobody can be assigned to their own growth.</p>}
            </fieldset>
          </>
        )}
        {error && <p role="alert" className="rounded-xl bg-status-actionBg px-3 py-2 text-sm text-charcoal" data-grant-error>{error}</p>}
        {notice && <p role="status" className="rounded-xl bg-status-readyBg px-3 py-2 text-sm text-charcoal" data-grant-notice>{notice}</p>}
        <button type="submit" className="btn-primary min-h-[44px] self-start" disabled={busy || !profileId || !staffIds.length || !caps.length} data-grant-save>{busy ? "Saving…" : "Give access"}</button>
      </form>
    </section>
  );
}
