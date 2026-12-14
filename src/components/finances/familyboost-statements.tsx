"use client";

// The quarter's FamilyBoost statements: one row per family, with what needs
// sorting out before it can be sent. Preview or download any statement
// (a draft until approved), or send yourself a test.

import { Fragment, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { cn, formatCurrency } from "@/lib/utils";
import { SearchField, FilterChips } from "@/components/finances/finance-page";
import { sendFamilyBoostTest } from "@/lib/actions/familyboost";
import { listFamilyTestAddresses } from "@/lib/actions/family-comms";

export type StatementRow = {
  billPayerId: string;
  family: string;
  email: string | null;
  children: Array<{ name: string; fees: number; subsidies: number; net: number; weeks: number }>;
  fees: number;
  subsidies: number;
  net: number;
  status: "ready" | "review" | "no_fees";
  issues: Array<{ level: "block" | "warn"; text: string }>;
};

type Filter = "all" | "ready" | "review" | "no_fees";
const STATUS = { ready: "Ready", review: "Needs review", no_fees: "No fees" } as const;

export function FamilyBoostStatements({ quarterKey, quarters, rows }: { quarterKey: string; quarters: Array<{ key: string; label: string }>; rows: StatementRow[] }) {
  const router = useRouter();
  const busy = useRef(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<string | null>(null);
  const [addresses, setAddresses] = useState<string[]>([]);
  const [testTo, setTestTo] = useState("");
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!ticked.size || addresses.length) return;
    listFamilyTestAddresses().then((a) => {
      setAddresses(a);
      setTestTo(a[0] ?? "");
    });
  }, [ticked.size, addresses.length]);

  const q = query.trim().toLowerCase();
  const visible = rows.filter((r) => (filter === "all" || r.status === filter) && (!q || r.family.toLowerCase().includes(q) || r.children.some((c) => c.name.toLowerCase().includes(q))));
  const allTicked = visible.length > 0 && visible.every((r) => ticked.has(r.billPayerId));
  const pdf = (id: string, download = false) => `/finances/familyboost/statement?quarter=${encodeURIComponent(quarterKey)}&family=${encodeURIComponent(id)}${download ? "&download=1" : ""}`;
  const options: Array<{ value: Filter; label: string; count: number }> = [
    { value: "all", label: "All", count: rows.length },
    { value: "ready", label: "Ready", count: rows.filter((r) => r.status === "ready").length },
    { value: "review", label: "Needs review", count: rows.filter((r) => r.status === "review").length },
    { value: "no_fees", label: "No fees", count: rows.filter((r) => r.status === "no_fees").length },
  ];

  async function sendTests() {
    if (busy.current || !testTo) return;
    const ids = rows.filter((r) => ticked.has(r.billPayerId)).map((r) => r.billPayerId).slice(0, 10);
    busy.current = true;
    setSending(true);
    setNotice(null);
    const results: string[] = [];
    let failed = 0;
    for (const id of ids) {
      const res = await sendFamilyBoostTest(quarterKey, id, testTo);
      if (!res.success) {
        failed++;
        results.push(res.error);
      }
    }
    busy.current = false;
    setSending(false);
    setNotice(failed ? { ok: false, text: results.join(" ") } : { ok: true, text: `${ids.length} test${ids.length === 1 ? "" : "s"} sent to ${testTo}, marked [Test] and Draft. Nothing was sent to any family.` });
  }

  return (
    <section aria-label="FamilyBoost statements" className="flex flex-col rounded-2xl border border-charcoal/10 bg-white" data-familyboost-statements>
      <div className="flex flex-col gap-3 border-b border-charcoal/10 px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-sm text-charcoal">
            Quarter
            <select className="input" value={quarterKey} onChange={(e) => router.push(`/finances/familyboost?quarter=${e.target.value}`)} data-fb-quarter>
              {quarters.map((qq) => (
                <option key={qq.key} value={qq.key}>
                  {qq.label}
                </option>
              ))}
            </select>
          </label>
          <SearchField id="fb-search" label="Search" value={query} onChange={setQuery} placeholder="Family or child" />
        </div>
        <FilterChips label="Show" options={options} value={filter} onChange={setFilter} />
        {ticked.size > 0 && (
          <div className="flex flex-wrap items-end gap-2 rounded-xl bg-lilac-50/70 px-3 py-2 text-sm" data-fb-bulk>
            <span className="self-center font-medium text-charcoal">{ticked.size} ticked</span>
            <label className="flex flex-col gap-1 text-xs text-charcoal/80">
              Send a test of {ticked.size === 1 ? "this statement" : `these ${Math.min(ticked.size, 10)} statements`} to
              <select className="input" value={testTo} onChange={(e) => setTestTo(e.target.value)} data-fb-test-to>
                {addresses.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className="btn-primary" disabled={sending || !testTo} onClick={sendTests} data-fb-test>
              {sending ? "Sending…" : "Send test email to myself"}
            </button>
            <button type="button" className="self-center text-sm font-medium text-lilac-700 hover:underline" onClick={() => setTicked(new Set())}>
              Clear
            </button>
          </div>
        )}
        {notice && (
          <p role={notice.ok ? "status" : "alert"} className={notice.ok ? "rounded-xl bg-status-readyBg px-3 py-2 text-sm text-charcoal" : "rounded-xl border border-status-action/40 bg-status-actionBg px-3 py-2 text-sm text-charcoal"} data-fb-notice>
            {notice.text}
          </p>
        )}
      </div>
      {rows.length === 0 ? (
        <p className="px-5 py-6 text-sm text-charcoal/70">No family has been charged anything in this quarter yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-sm">
            <thead>
              <tr className="border-b border-charcoal/10 text-left text-xs font-medium text-charcoal/70">
                <th scope="col" className="w-10 py-2.5 pl-5 pr-1">
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-charcoal/30 accent-lilac-600"
                    checked={allTicked}
                    aria-label={`Tick all ${visible.length} shown`}
                    onChange={() =>
                      setTicked((t) => {
                        const n = new Set(t);
                        if (allTicked) visible.forEach((r) => n.delete(r.billPayerId));
                        else visible.forEach((r) => n.add(r.billPayerId));
                        return n;
                      })
                    }
                    data-fb-tick-all
                  />
                </th>
                <th scope="col" className="px-3 py-2.5">Family account</th>
                <th scope="col" className="px-3 py-2.5">Children</th>
                <th scope="col" className="px-3 py-2.5 text-right">Total fees</th>
                <th scope="col" className="px-3 py-2.5 text-right">Subsidies and discounts</th>
                <th scope="col" className="px-3 py-2.5 text-right">Net fees</th>
                <th scope="col" className="px-3 py-2.5">Status</th>
                <th scope="col" className="px-3 py-2.5 pr-5 text-right">Statement</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-charcoal/10">
              {visible.map((r) => {
                const blocks = r.issues.filter((i) => i.level === "block");
                const warns = r.issues.filter((i) => i.level === "warn");
                const isOpen = open === r.billPayerId;
                return (
                  <Fragment key={r.billPayerId}>
                    <tr className={ticked.has(r.billPayerId) ? "bg-lilac-50/60" : "hover:bg-lilac-50"} data-fb-row={r.family}>
                      <td className="w-10 py-2.5 pl-5 pr-1 align-top">
                        <input
                          type="checkbox"
                          className="h-4 w-4 rounded border-charcoal/30 accent-lilac-600"
                          checked={ticked.has(r.billPayerId)}
                          aria-label={`Tick ${r.family}`}
                          onChange={() =>
                            setTicked((t) => {
                              const n = new Set(t);
                              if (n.has(r.billPayerId)) n.delete(r.billPayerId);
                              else n.add(r.billPayerId);
                              return n;
                            })
                          }
                          data-fb-tick={r.family}
                        />
                      </td>
                      <td className="px-3 py-2.5 align-top">
                        <span className="font-medium text-charcoal">{r.family}</span>
                        {!r.email && <span className="block text-xs text-charcoal/70">No email address</span>}
                      </td>
                      <td className="px-3 py-2.5 align-top text-charcoal">{r.children.map((c) => c.name).join(", ") || "—"}</td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right align-top tabular-nums">{formatCurrency(r.fees)}</td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right align-top tabular-nums">{r.subsidies ? `−${formatCurrency(r.subsidies)}` : "—"}</td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right align-top font-semibold tabular-nums">{formatCurrency(r.net)}</td>
                      <td className="px-3 py-2.5 align-top">
                        <span
                          className={cn(
                            "inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold",
                            r.status === "ready" ? "bg-status-readyBg text-status-ready" : r.status === "review" ? "bg-status-attentionBg text-charcoal" : "bg-charcoal/5 text-charcoal/70"
                          )}
                          data-fb-status={r.status}
                        >
                          {STATUS[r.status]}
                        </span>
                        {r.issues.length > 0 && (
                          <button type="button" className="ml-2 text-xs font-medium text-lilac-700 hover:underline" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : r.billPayerId)} data-fb-issues-toggle={r.family}>
                            {blocks.length ? `${blocks.length} to sort out` : `${warns.length} to check`}
                          </button>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 pr-5 text-right align-top">
                        <a href={pdf(r.billPayerId)} target="_blank" rel="noreferrer" className="font-medium text-lilac-700 hover:underline" data-fb-preview={r.family}>
                          Preview PDF
                        </a>
                        <span className="text-charcoal/30"> · </span>
                        <a href={pdf(r.billPayerId, true)} className="font-medium text-lilac-700 hover:underline" data-fb-download={r.family}>
                          Download
                        </a>
                      </td>
                    </tr>
                    {isOpen && (
                      <tr>
                        <td />
                        <td colSpan={7} className="px-3 pb-3 pr-5">
                          <ul className="flex flex-col gap-1 text-sm" data-fb-issues={r.family}>
                            {[...blocks, ...warns].map((i, n) => (
                              <li key={n} className={i.level === "block" ? "text-status-action" : "text-charcoal/80"}>
                                {i.level === "block" ? "To sort out: " : "Check: "}
                                {i.text}
                              </li>
                            ))}
                          </ul>
                          {r.children.length > 0 && (
                            <p className="mt-2 text-xs text-charcoal/70">
                              {r.children.map((c) => `${c.name}: ${formatCurrency(c.fees)} fees − ${formatCurrency(c.subsidies)} = ${formatCurrency(c.net)} (${c.weeks} weeks)`).join(" · ")}
                            </p>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
