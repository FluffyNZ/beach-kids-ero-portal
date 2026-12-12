"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { addSibling, listSiblingCandidates, type SiblingCandidate } from "@/lib/actions/siblings";
import type { SiblingPlan } from "@/lib/children/siblings";

/**
 * Add a sibling: pick the brother or sister, see exactly what will change,
 * then confirm. Siblings share one family account, so one child moves onto
 * the other's — which also puts both children's fees on that account's
 * invoices and gives the sibling discount. Nothing changes until "Make them
 * siblings" is pressed; invoices already issued are never changed.
 */
export function AddSibling({ childId, childName }: { childId: string; childName: string }) {
  const router = useRouter();
  const filterId = useId();
  const [open, setOpen] = useState(false);
  const [candidates, setCandidates] = useState<SiblingCandidate[] | null>(null);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<SiblingCandidate | null>(null);
  const [accountId, setAccountId] = useState<string | null>(null);
  const [plan, setPlan] = useState<SiblingPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const first = childName.trim().split(/\s+/)[0];

  useEffect(() => {
    if (!open || candidates) return;
    listSiblingCandidates(childId)
      .then((res) => (res.ok ? setCandidates(res.children) : setError(res.error)))
      .catch(() => setError("The list of children couldn't be loaded. Check the connection and try again."));
  }, [open, candidates, childId]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (candidates ?? []).filter((c) => !q || c.name.toLowerCase().includes(q) || (c.accountName ?? "").toLowerCase().includes(q));
  }, [candidates, query]);

  async function preview(sibling: SiblingCandidate, account: string | null) {
    setPicked(sibling);
    setAccountId(account);
    setBusy(true);
    setError(null);
    try {
      const res = await addSibling({ childId, siblingId: sibling.id, accountId: account });
      if (!res.ok) setError(res.error);
      else setPlan(res.plan);
    } catch {
      setError("Couldn't check that. Check the connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    if (!picked) return;
    setBusy(true);
    setError(null);
    try {
      const res = await addSibling({ childId, siblingId: picked.id, accountId, confirm: true });
      if (!res.ok) return setError(res.error);
      setDone(res.message ?? "Saved.");
      setOpen(false);
      setPicked(null);
      setPlan(null);
      setCandidates(null);
      router.refresh();
    } catch {
      setError("Not saved — check the connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const reset = () => {
    setPicked(null);
    setPlan(null);
    setAccountId(null);
    setError(null);
  };

  if (!open) {
    return (
      <div className="mt-3 flex flex-col gap-2">
        {done && (
          <p className="font-medium text-status-ready" data-sibling-done>
            ✓ {done}
          </p>
        )}
        <button type="button" className="btn-secondary self-start px-3 py-1.5" onClick={() => { setOpen(true); setDone(null); }} data-add-sibling>
          + Add a sibling
        </button>
      </div>
    );
  }

  return (
    <div className="mt-3 flex flex-col gap-3 rounded-xl bg-canvas px-3 py-3" data-add-sibling-panel>
      {!picked ? (
        <>
          <p className="text-sm font-medium text-charcoal">Who is {first}&apos;s brother or sister?</p>
          {candidates === null && !error ? (
            <p className="text-sm text-charcoal/70">Loading children…</p>
          ) : (
            <>
              <label htmlFor={filterId} className="sr-only">
                Filter children
              </label>
              <input id={filterId} type="search" className="input" autoComplete="off" placeholder="Filter by name or family account" value={query} onChange={(e) => setQuery(e.target.value)} data-sibling-filter />
              <ul className="max-h-64 overflow-y-auto rounded-lg border border-charcoal/10 bg-white py-1" data-sibling-list>
                {shown.length === 0 ? (
                  <li className="px-3 py-2 text-sm text-charcoal/70">No children match.</li>
                ) : (
                  shown.map((c) => (
                    <li key={c.id}>
                      <button type="button" className="block w-full px-3 py-2 text-left text-sm hover:bg-lilac-50 focus-visible:bg-lilac-50 focus-visible:outline-none" onClick={() => void preview(c, null)} disabled={busy} data-sibling-option={c.name}>
                        <span className="font-medium text-charcoal">{c.name}</span>
                        <span className="block text-xs text-charcoal/70">
                          {c.accountName ? `Family account: ${c.accountName}` : "No family account yet"}
                          {c.status !== "active" ? " · No longer enrolled" : ""}
                        </span>
                      </button>
                    </li>
                  ))
                )}
              </ul>
            </>
          )}
        </>
      ) : busy && !plan ? (
        <p className="text-sm text-charcoal/70">Checking…</p>
      ) : plan ? (
        <div className="flex flex-col gap-2 text-sm text-charcoal" data-sibling-plan={plan.kind}>
          {plan.kind === "already" && <p>{picked.name} is already {first}&apos;s sibling — they&apos;re on the same family account.</p>}
          {plan.kind === "neither" && (
            <p>
              Neither {first} nor {picked.name} has a family account yet. Set one for either child with Edit profile (Bill payer), then add the sibling here.
            </p>
          )}
          {plan.kind === "refused" && <p>{plan.reason}</p>}
          {plan.kind === "choose" && (
            <>
              <p>
                {first} and {picked.name} are on different family accounts. Siblings share one — which should both children be on?
              </p>
              <div className="flex flex-col gap-1.5">
                {plan.options.map((o) => (
                  <button key={o.accountId} type="button" className="btn-secondary justify-start text-left" disabled={busy} onClick={() => void preview(picked, o.accountId)} data-sibling-account={o.accountName}>
                    {o.accountName} <span className="font-normal text-charcoal/70">({o.childName}&apos;s now)</span>
                  </button>
                ))}
              </div>
            </>
          )}
          {plan.kind === "move" && (
            <>
              <p className="font-medium">
                {plan.moveChildName} will move onto the <span className="whitespace-nowrap">{plan.toAccountName}</span> family account{plan.fromAccountName ? ` (from ${plan.fromAccountName})` : ""}.
              </p>
              <ul className="list-disc pl-5 text-charcoal/80">
                <li>Both show as siblings, and each other&apos;s contacts are listed first when adding contacts.</li>
                <li>From now on both children&apos;s fees go on {plan.toAccountName}&apos;s invoices, and the sibling discount applies.</li>
                <li>Invoices already issued aren&apos;t changed.</li>
                {plan.leftBehind.length > 0 && (
                  <li className="font-medium text-charcoal" data-sibling-left-behind>
                    {plan.leftBehind.join(", ")} will stay on {plan.fromAccountName}. Add them here too if they&apos;re part of the same family.
                  </li>
                )}
              </ul>
            </>
          )}
        </div>
      ) : null}
      {error && (
        <p role="alert" className="rounded-xl bg-status-actionBg px-3 py-2 text-sm text-charcoal" data-sibling-error>
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {plan?.kind === "move" && (
          <button type="button" className="btn-primary" disabled={busy} onClick={() => void confirm()} data-sibling-confirm>
            {busy ? "Saving…" : "Make them siblings"}
          </button>
        )}
        {picked && (
          <button type="button" className="btn-ghost" disabled={busy} onClick={reset} data-sibling-back>
            Choose someone else
          </button>
        )}
        <button
          type="button"
          className="btn-ghost"
          disabled={busy}
          onClick={() => {
            reset();
            setOpen(false);
          }}
          data-sibling-cancel
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
