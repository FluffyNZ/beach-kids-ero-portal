"use client";

import { useRouter, useSearchParams, usePathname } from "next/navigation";

/** Filters default to "All children" / "All dates" — records here are rare
 * enough, and reviewed far enough after the fact, that scoping the list to
 * the current month by default would hide history a manager likely wants
 * to see. Both filters are opt-in narrowing, not a default month view. */
export function RecordFiltersBar({ allChildren }: { allChildren: Array<{ id: string; full_name: string }> }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const child = searchParams.get("child") ?? "";
  const month = searchParams.get("month") ?? "";
  const signed = searchParams.get("signed") === "no" ? "no" : "";

  function setParam(key: "child" | "month" | "signed", value: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (value) params.set(key, value);
    else params.delete(key);
    const qs = params.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname);
  }

  return (
    <div role="group" aria-label="Filter records" className="flex min-w-0 flex-wrap items-end gap-2">
      <div className="min-w-0">
        <label htmlFor="ai-filter-child" className="label">
          Child
        </label>
        <select id="ai-filter-child" className="input min-h-[44px] w-auto max-w-[12rem] sm:max-w-none" value={child} onChange={(e) => setParam("child", e.target.value)}>
          <option value="">All children</option>
          {allChildren.map((c) => (
            <option key={c.id} value={c.id}>
              {c.full_name}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label htmlFor="ai-filter-month" className="label">
          Month
        </label>
        <input id="ai-filter-month" type="month" className="input min-h-[44px] w-auto" value={month} onChange={(e) => setParam("month", e.target.value)} />
      </div>

      <div>
        <label htmlFor="ai-filter-signed" className="label">
          Parent signature
        </label>
        <select id="ai-filter-signed" className="input min-h-[44px] w-auto" value={signed} onChange={(e) => setParam("signed", e.target.value)} data-filter-signed>
          <option value="">All records</option>
          <option value="no">Waiting for a signature</option>
        </select>
      </div>

      {(child || month || signed) && (
        <button type="button" className="btn-ghost min-h-[44px] px-3" onClick={() => router.push(pathname)}>
          Clear
        </button>
      )}
    </div>
  );
}
