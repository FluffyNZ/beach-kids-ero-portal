"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";
import { money } from "@/lib/fees/matching";
import { axisMoney, niceTicks, type Bar, type Bucket } from "@/lib/expenses/dashboard";

// Charts for Finance → Funding. Two series at most, in fixed order:
// income = slot 1 (blue), spending = slot 2 (orange), checked with the
// palette validator (orange sits below 3:1 on white, so every chart has a
// legend and a table view). Thin marks, hairline grid, one axis.

const C = { income: "#257de0", spending: "#f47230", grid: "#e7e7e7", base: "#c2c2c2" };
const SERIES = [
  { key: "income" as const, label: "Income", color: C.income },
  { key: "spending" as const, label: "Approved spending", color: C.spending },
];

function Legend({ items }: { items: Array<{ label: string; color: string; line?: boolean }> }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-charcoal/70" aria-label="Legend">
      {items.map((s) => (
        <li key={s.label} className="flex items-center gap-1.5">
          <span aria-hidden="true" className={s.line ? "h-0.5 w-4 rounded-full" : "h-2.5 w-2.5 rounded-[3px]"} style={{ background: s.color }} />
          {s.label}
        </li>
      ))}
    </ul>
  );
}

function TableToggle({ shown, onToggle }: { shown: boolean; onToggle: () => void }) {
  return (
    <button type="button" className="text-xs font-medium text-lilac-700 underline-offset-2 hover:underline" aria-pressed={shown} onClick={onToggle} data-table-toggle>
      {shown ? "Show the chart" : "Show as a table"}
    </button>
  );
}

function BucketTable({ buckets, caption, unit }: { buckets: Bucket[]; caption: string; unit: string }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[20rem] text-left text-sm" data-chart-table>
        <caption className="sr-only">{caption}</caption>
        <thead className="text-xs text-charcoal/70">
          <tr>
            <th className="py-1.5 pr-3 font-medium">{unit}</th>
            <th className="py-1.5 pr-3 text-right font-medium">Income</th>
            <th className="py-1.5 pr-3 text-right font-medium">Approved spending</th>
            <th className="py-1.5 text-right font-medium">Difference</th>
          </tr>
        </thead>
        <tbody>
          {buckets.map((b) => (
            <tr key={b.start} className="border-t border-charcoal/10">
              <td className="py-1.5 pr-3">{b.label}</td>
              <td className="py-1.5 pr-3 text-right tabular-nums">{money(b.income)}</td>
              <td className="py-1.5 pr-3 text-right tabular-nums">{money(b.spending)}</td>
              <td className="py-1.5 text-right tabular-nums">{money(b.income - b.spending)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Tip({ title, rows, left }: { title: string; rows: Array<{ label: string; value: number; color: string }>; left: number }) {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute top-0 z-10 w-max min-w-[10rem] -translate-x-1/2 rounded-lg border border-charcoal/10 bg-white px-3 py-2 text-xs shadow-lg"
      style={{ left: `${Math.min(88, Math.max(12, left))}%` }}
      data-tooltip
    >
      <p className="mb-1 text-charcoal/70">{title}</p>
      {rows.map((r) => (
        <p key={r.label} className="flex items-center gap-2">
          <span aria-hidden="true" className="h-0.5 w-3 rounded-full" style={{ background: r.color }} />
          <span className="font-semibold tabular-nums text-charcoal">{money(r.value)}</span>
          <span className="text-charcoal/70">{r.label}</span>
        </p>
      ))}
    </div>
  );
}

function YAxis({ ticks, top }: { ticks: number[]; top: number }) {
  return (
    <div className="relative w-12 shrink-0 text-right text-[11px] tabular-nums text-charcoal/60" aria-hidden="true">
      {ticks.map((t) => (
        <span key={t} className="absolute right-1.5 leading-none" style={{ bottom: `${(t / top) * 100}%`, transform: "translateY(50%)" }}>
          {axisMoney(t, top)}
        </span>
      ))}
    </div>
  );
}

function Grid({ ticks, top }: { ticks: number[]; top: number }) {
  return (
    <>
      {ticks.map((t) => (
        <div key={t} aria-hidden="true" className="absolute inset-x-0 h-px" style={{ bottom: `${(t / top) * 100}%`, background: t === 0 ? C.base : C.grid }} />
      ))}
    </>
  );
}

const range = (b: Bucket, unit: "week" | "month") => (unit === "week" ? `Week of ${b.label}` : b.label);

/** Income against approved spending, a pair of columns per week (or month). */
export function IncomeSpendColumns({ buckets, unit, caption }: { buckets: Bucket[]; unit: "week" | "month"; caption: string }) {
  const [table, setTable] = useState(false);
  const [active, setActive] = useState<number | null>(null);
  const max = Math.max(0, ...buckets.map((b) => Math.max(b.income, b.spending)));
  const ticks = niceTicks(max);
  const top = ticks[ticks.length - 1] || 1;
  const every = Math.max(1, Math.ceil(buckets.length / 8));
  return (
    <figure className="flex flex-col gap-3" data-chart="income-spending">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Legend items={SERIES} />
        <TableToggle shown={table} onToggle={() => setTable(!table)} />
      </div>
      {table ? (
        <BucketTable buckets={buckets} caption={caption} unit={unit === "week" ? "Week of" : "Month"} />
      ) : max === 0 ? (
        <p className="rounded-xl border border-dashed border-charcoal/15 px-4 py-8 text-center text-sm text-charcoal/70" data-chart-empty>
          Nothing counted or approved in these dates yet.
        </p>
      ) : (
        <div className="flex flex-col">
          <div className="flex h-56">
            <YAxis ticks={ticks} top={top} />
            <div className="relative flex-1" onMouseLeave={() => setActive(null)}>
              <Grid ticks={ticks} top={top} />
              <div className="absolute inset-0 flex items-stretch">
                {buckets.map((b, n) => (
                  <button
                    key={b.start}
                    type="button"
                    className={cn("flex h-full min-w-0 flex-1 items-end justify-center gap-[2px] rounded-sm outline-none focus-visible:bg-charcoal/[0.04]", active === n && "bg-charcoal/[0.04]")}
                    aria-label={`${range(b, unit)}: income ${money(b.income)}, approved spending ${money(b.spending)}`}
                    onMouseEnter={() => setActive(n)}
                    onFocus={() => setActive(n)}
                    onBlur={() => setActive(null)}
                    data-bucket={b.start}
                  >
                    {(["income", "spending"] as const).map((k) => (
                      <span
                        key={k}
                        aria-hidden="true"
                        className="block w-[38%] max-w-[24px] rounded-t-[4px]"
                        style={{ height: b[k] > 0 ? `${Math.max(1, (b[k] / top) * 100)}%` : 0, background: k === "income" ? C.income : C.spending, opacity: b.future ? 0.35 : 1 }}
                      />
                    ))}
                  </button>
                ))}
              </div>
              {active !== null && buckets[active] && (
                <Tip
                  title={range(buckets[active], unit)}
                  left={((active + 0.5) / buckets.length) * 100}
                  rows={[
                    { label: "income", value: buckets[active].income, color: C.income },
                    { label: "approved spending", value: buckets[active].spending, color: C.spending },
                  ]}
                />
              )}
            </div>
          </div>
          <div className="ml-12 mt-1 flex" aria-hidden="true">
            {buckets.map((b, n) => (
              <span key={b.start} className="min-w-0 flex-1 overflow-visible whitespace-nowrap text-center text-[11px] text-charcoal/60">
                {n % every === 0 ? b.label : ""}
              </span>
            ))}
          </div>
        </div>
      )}
      <figcaption className="sr-only">{caption}</figcaption>
    </figure>
  );
}

/** Six months of income and approved spending as two lines. */
export function MonthlyTrend({ buckets, caption }: { buckets: Bucket[]; caption: string }) {
  const [table, setTable] = useState(false);
  const [active, setActive] = useState<number | null>(null);
  const max = Math.max(0, ...buckets.map((b) => Math.max(b.income, b.spending)));
  const ticks = niceTicks(max);
  const top = ticks[ticks.length - 1] || 1;
  const n = buckets.length;
  const x = (i: number) => ((i + 0.5) / n) * 100;
  const y = (v: number) => 100 - (v / top) * 100;
  const path = (k: "income" | "spending") => buckets.map((b, i) => `${i ? "L" : "M"}${x(i)},${y(b[k])}`).join(" ");
  return (
    <figure className="flex flex-col gap-3" data-chart="trend">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Legend items={SERIES.map((s) => ({ ...s, line: true }))} />
        <TableToggle shown={table} onToggle={() => setTable(!table)} />
      </div>
      {table ? (
        <BucketTable buckets={buckets} caption={caption} unit="Month" />
      ) : max === 0 ? (
        <p className="rounded-xl border border-dashed border-charcoal/15 px-4 py-8 text-center text-sm text-charcoal/70" data-chart-empty>
          Nothing counted or approved in these months yet.
        </p>
      ) : (
        <div className="flex flex-col">
          <div className="flex h-48">
            <YAxis ticks={ticks} top={top} />
            <div className="relative flex-1" onMouseLeave={() => setActive(null)}>
              <Grid ticks={ticks} top={top} />
              <svg className="absolute inset-0 h-full w-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                {active !== null && <line x1={x(active)} x2={x(active)} y1={0} y2={100} stroke={C.base} strokeWidth={1} vectorEffect="non-scaling-stroke" />}
                {(["income", "spending"] as const).map((k) => (
                  <path key={k} d={path(k)} fill="none" stroke={k === "income" ? C.income : C.spending} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
                ))}
              </svg>
              {buckets.map((b, i) =>
                (["income", "spending"] as const).map((k) => (
                  <span
                    key={`${b.start}-${k}`}
                    aria-hidden="true"
                    className="absolute h-2.5 w-2.5 -translate-x-1/2 translate-y-1/2 rounded-full ring-2 ring-white"
                    style={{ left: `${x(i)}%`, bottom: `${100 - y(b[k])}%`, background: k === "income" ? C.income : C.spending, opacity: i === active || i === n - 1 ? 1 : 0 }}
                  />
                ))
              )}
              <div className="absolute inset-0 flex">
                {buckets.map((b, i) => (
                  <button
                    key={b.start}
                    type="button"
                    className="h-full flex-1 outline-none focus-visible:bg-charcoal/[0.04]"
                    aria-label={`${b.label}: income ${money(b.income)}, approved spending ${money(b.spending)}`}
                    onMouseEnter={() => setActive(i)}
                    onFocus={() => setActive(i)}
                    onBlur={() => setActive(null)}
                    data-month={b.start}
                  />
                ))}
              </div>
              {active !== null && buckets[active] && (
                <Tip
                  title={buckets[active].label}
                  left={x(active)}
                  rows={[
                    { label: "income", value: buckets[active].income, color: C.income },
                    { label: "approved spending", value: buckets[active].spending, color: C.spending },
                  ]}
                />
              )}
            </div>
          </div>
          <div className="ml-12 mt-1 flex" aria-hidden="true">
            {buckets.map((b) => (
              <span key={b.start} className="min-w-0 flex-1 text-center text-[11px] text-charcoal/60">
                {b.label}
              </span>
            ))}
          </div>
        </div>
      )}
      <figcaption className="sr-only">{caption}</figcaption>
    </figure>
  );
}

/** One series as horizontal bars, each with its value at the tip. */
export function SpendBars({ bars, empty, name }: { bars: Bar[]; empty: string; name: string }) {
  const max = Math.max(0, ...bars.map((b) => b.value));
  if (max <= 0) {
    return (
      <p className="rounded-xl border border-dashed border-charcoal/15 px-4 py-8 text-center text-sm text-charcoal/70" data-chart-empty>
        {empty}
      </p>
    );
  }
  return (
    <ul className="flex flex-col gap-2.5" aria-label={name} data-chart={name}>
      {bars.map((b) => (
        <li key={b.key} className="grid grid-cols-[minmax(6rem,11rem)_1fr] items-center gap-3 text-sm" data-bar={b.label}>
          <span className="break-words text-charcoal">{b.label}</span>
          <span className="flex min-w-0 items-center gap-2">
            <span className="relative h-3 min-w-0 flex-1">
              <span aria-hidden="true" className="absolute inset-y-0 left-0 rounded-r-[4px]" style={{ width: b.value > 0 ? `${Math.max(0.5, (b.value / max) * 100)}%` : 0, background: C.spending }} />
            </span>
            <span className="w-24 shrink-0 text-right tabular-nums text-charcoal" data-bar-value>
              {money(b.value)}
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}
