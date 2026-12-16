"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import { Note } from "@/components/finances/expense-review";
import {
  addExpenseCategory,
  archiveExpenseCategory,
  deletePayeeRule,
  renameExpenseCategory,
  savePayeeRule,
  setSupplierInStockOrders,
  type RuleInput,
} from "@/lib/actions/expenses";
import type { ExpenseCategory, ExpenseSettingsData } from "@/lib/data/expenses";

type Ready = Extract<ExpenseSettingsData, { state: "ready" }>;

function useAction() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, msg: string, after?: () => void) =>
    start(async () => {
      setError(null);
      setNotice(null);
      const r = await fn();
      if (!r.ok) return setError((r as any).error);
      setNotice(msg);
      after?.();
      router.refresh();
    });
  return { pending, notice, error, run };
}

function CategoryRow({ c, children, sub, run, pending }: { c: ExpenseCategory; children?: React.ReactNode; sub?: boolean; run: ReturnType<typeof useAction>["run"]; pending: boolean }) {
  const [name, setName] = useState<string | null>(null);
  return (
    <li className={cn("flex flex-col gap-1.5", sub ? "pl-5" : "")} data-category-row={c.id} data-archived={c.archived ? "1" : undefined}>
      <div className="flex flex-wrap items-center gap-2">
        {name === null ? (
          <span className={cn("min-w-0 flex-1 text-sm", sub ? "text-charcoal/90" : "font-medium text-charcoal", c.archived && "text-charcoal/50 line-through")}>
            {c.name}
            {c.archived && <span className="ml-1.5 text-xs no-underline">(archived)</span>}
          </span>
        ) : (
          <input className="input min-w-0 flex-1" value={name} onChange={(e) => setName(e.target.value)} aria-label={`New name for ${c.name}`} data-rename-input />
        )}
        {name === null ? (
          <>
            {!c.archived && (
              <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={() => setName(c.name)} data-rename>
                Rename
              </button>
            )}
            <button type="button" className="btn-ghost px-2 py-1 text-xs" disabled={pending} onClick={() => run(() => archiveExpenseCategory(c.id, !c.archived), c.archived ? `Restored “${c.name}”.` : `Archived “${c.name}”. Past approvals keep it.`)} data-archive>
              {c.archived ? "Restore" : "Archive"}
            </button>
          </>
        ) : (
          <>
            <button type="button" className="btn-secondary px-3 py-1" disabled={pending || !name.trim()} onClick={() => run(() => renameExpenseCategory(c.id, name), `Renamed to “${name.trim()}”.`, () => setName(null))} data-save-rename>
              Save
            </button>
            <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={() => setName(null)}>
              Cancel
            </button>
          </>
        )}
      </div>
      {children}
    </li>
  );
}

function AddCategory({ parentId, label, run, pending }: { parentId: string | null; label: string; run: ReturnType<typeof useAction>["run"]; pending: boolean }) {
  const [name, setName] = useState("");
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => addExpenseCategory(name, parentId), `Added “${name.trim()}”.`, () => setName(""));
      }}
    >
      <input className="input min-w-0 flex-1 sm:max-w-xs" value={name} onChange={(e) => setName(e.target.value)} placeholder={label} aria-label={label} data-add-category-name={parentId ?? "top"} />
      <button type="submit" className="btn-secondary px-3 py-1.5" disabled={pending || !name.trim()} data-add-category={parentId ?? "top"}>
        Add
      </button>
    </form>
  );
}

const EMPTY_RULE: RuleInput = { id: null, payeeLabel: "", supplierId: null, categoryId: null, subcategoryId: null, roomId: null, roomIsCentre: false };

function RuleForm({ data, initial, onCancel, run, pending }: { data: Ready; initial: RuleInput; onCancel: () => void; run: ReturnType<typeof useAction>["run"]; pending: boolean }) {
  const [r, setR] = useState<RuleInput>(initial);
  const tops = data.categories.filter((c) => c.parentId === null && (!c.archived || c.id === initial.categoryId));
  const subs = data.categories.filter((c) => c.parentId === r.categoryId && (!c.archived || c.id === initial.subcategoryId));
  const roomValue = r.roomIsCentre ? "centre" : r.roomId ?? "";
  return (
    <form
      className="grid grid-cols-1 gap-2 rounded-xl border border-charcoal/10 bg-white p-3 sm:grid-cols-2 lg:grid-cols-5"
      data-rule-form
      onSubmit={(e) => {
        e.preventDefault();
        run(() => savePayeeRule(r), r.id ? "Rule saved." : `Rule added for “${r.payeeLabel.trim()}”.`, onCancel);
      }}
    >
      <label className="flex flex-col gap-1 text-sm">
        <span className="label">Payee (exactly)</span>
        <input className="input" value={r.payeeLabel} onChange={(e) => setR({ ...r, payeeLabel: e.target.value })} data-rule-payee />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="label">Supplier</span>
        <select className="input" value={r.supplierId ?? ""} onChange={(e) => setR({ ...r, supplierId: e.target.value || null })} data-rule-supplier>
          <option value="">None</option>
          {data.suppliers
            .filter((s) => !s.archivedAt || s.id === initial.supplierId)
            .map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="label">Category</span>
        <select className="input" value={r.categoryId ?? ""} onChange={(e) => setR({ ...r, categoryId: e.target.value || null, subcategoryId: null })} data-rule-category>
          <option value="">None</option>
          {tops.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="label">Subcategory</span>
        <select className="input" value={r.subcategoryId ?? ""} onChange={(e) => setR({ ...r, subcategoryId: e.target.value || null })} disabled={subs.length === 0}>
          <option value="">None</option>
          {subs.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="label">Room</span>
        <select className="input" value={roomValue} onChange={(e) => setR({ ...r, roomIsCentre: e.target.value === "centre", roomId: e.target.value && e.target.value !== "centre" ? e.target.value : null })} data-rule-room>
          <option value="">Don&apos;t suggest a room</option>
          <option value="centre">Centre</option>
          {data.rooms.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
      </label>
      <div className="flex flex-wrap gap-2 sm:col-span-2 lg:col-span-5">
        <button type="submit" className="btn-primary" disabled={pending || !r.payeeLabel.trim()} data-save-rule>
          {r.id ? "Save rule" : "Add rule"}
        </button>
        <button type="button" className="btn-ghost" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export function ExpenseSettings({ data }: { data: Ready }) {
  const { pending, notice, error, run } = useAction();
  const [editing, setEditing] = useState<RuleInput | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const names = useMemo(() => new Map(data.categories.map((c) => [c.id, c.name])), [data.categories]);
  const supplierNames = useMemo(() => new Map(data.suppliers.map((s) => [s.id, s.name])), [data.suppliers]);
  const roomNames = useMemo(() => new Map(data.rooms.map((r) => [r.id, r.name])), [data.rooms]);
  const tops = data.categories.filter((c) => c.parentId === null && (showArchived || !c.archived));
  const archivedCount = data.categories.filter((c) => c.archived).length;

  return (
    <div className="flex flex-col gap-6">
      {notice && <Note tone="ok">{notice}</Note>}
      {error && <Note tone="error">{error}</Note>}

      <section aria-labelledby="cats" className="flex flex-col gap-3 rounded-2xl border border-charcoal/10 bg-white p-4" data-categories-section>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="cats" className="text-base font-semibold text-charcoal">
            Categories
          </h2>
          {archivedCount > 0 && (
            <label className="flex items-center gap-1.5 text-sm text-charcoal/80">
              <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} data-show-archived /> Show archived ({archivedCount})
            </label>
          )}
        </div>
        <p className="text-sm text-charcoal/70">Archiving hides a category from new approvals. Nothing is deleted, and past approvals keep their category.</p>
        <ul className="flex flex-col gap-3">
          {tops.map((c) => {
            const subs = data.categories.filter((x) => x.parentId === c.id && (showArchived || !x.archived));
            return (
              <CategoryRow key={c.id} c={c} run={run} pending={pending}>
                {(subs.length > 0 || !c.archived) && (
                  <ul className="flex flex-col gap-1.5 border-l border-charcoal/10 pl-1">
                    {subs.map((s) => (
                      <CategoryRow key={s.id} c={s} sub run={run} pending={pending} />
                    ))}
                    {!c.archived && data.stage2Ready && (
                      <li className="pl-5">
                        <AddCategory parentId={c.id} label={`Add a subcategory of ${c.name}`} run={run} pending={pending} />
                      </li>
                    )}
                  </ul>
                )}
              </CategoryRow>
            );
          })}
        </ul>
        <AddCategory parentId={null} label="Add a category" run={run} pending={pending} />
      </section>

      {!data.stage2Ready ? (
        <Note tone="info">Payee rules and the Stock Orders setting for suppliers need database update 0129 applied first.</Note>
      ) : (
        <>
          <section aria-labelledby="rules" className="flex flex-col gap-3 rounded-2xl border border-charcoal/10 bg-white p-4" data-rules-section>
            <h2 id="rules" className="text-base font-semibold text-charcoal">
              Payee rules
            </h2>
            <p className="text-sm text-charcoal/70">When a payment&apos;s payee is exactly this name (capitals and spaces aside), these are filled in as suggestions. A rule never approves anything; you still check and approve each payment.</p>
            {data.rules.length === 0 ? (
              <p className="text-sm text-charcoal/70" data-no-rules>
                No rules yet. Tick &ldquo;Suggest these next time&rdquo; when you approve a payment, or add one here.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[40rem] text-left text-sm" data-rules>
                  <thead className="text-xs text-charcoal/70">
                    <tr>
                      <th className="py-1.5 pr-3 font-medium">Payee</th>
                      <th className="py-1.5 pr-3 font-medium">Supplier</th>
                      <th className="py-1.5 pr-3 font-medium">Category</th>
                      <th className="py-1.5 pr-3 font-medium">Room</th>
                      <th className="py-1.5">
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.rules.map((r) => (
                      <tr key={r.id} className="border-t border-charcoal/10" data-rule={r.payeeKey}>
                        <td className="py-2 pr-3 font-medium text-charcoal">{r.payeeLabel}</td>
                        <td className="py-2 pr-3">{r.supplierId ? supplierNames.get(r.supplierId) ?? "—" : "—"}</td>
                        <td className="py-2 pr-3">
                          {r.categoryId ? names.get(r.categoryId) ?? "—" : "—"}
                          {r.subcategoryId ? ` › ${names.get(r.subcategoryId) ?? ""}` : ""}
                        </td>
                        <td className="py-2 pr-3">{r.roomIsCentre ? "Centre" : r.roomId ? roomNames.get(r.roomId) ?? "—" : "—"}</td>
                        <td className="whitespace-nowrap py-2 text-right">
                          <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={() => setEditing({ id: r.id, payeeLabel: r.payeeLabel, supplierId: r.supplierId, categoryId: r.categoryId, subcategoryId: r.subcategoryId, roomId: r.roomId, roomIsCentre: r.roomIsCentre })} data-edit-rule>
                            Edit
                          </button>
                          <button type="button" className="btn-ghost px-2 py-1 text-xs" disabled={pending} onClick={() => run(() => deletePayeeRule(r.id), `Rule for “${r.payeeLabel}” removed. Nothing already approved changes.`)} data-delete-rule>
                            Remove
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {editing ? (
              <RuleForm key={editing.id ?? "new"} data={data} initial={editing} onCancel={() => setEditing(null)} run={run} pending={pending} />
            ) : (
              <button type="button" className="btn-secondary self-start" onClick={() => setEditing(EMPTY_RULE)} data-new-rule>
                Add a rule
              </button>
            )}
          </section>

          <section aria-labelledby="sups" className="flex flex-col gap-3 rounded-2xl border border-charcoal/10 bg-white p-4" data-suppliers-section>
            <h2 id="sups" className="text-base font-semibold text-charcoal">
              Suppliers
            </h2>
            <p className="text-sm text-charcoal/70">One supplier list is shared with Stock Orders. Suppliers added from an expense (the power company, say) aren&apos;t shown in Stock Orders unless you tick them here.</p>
            <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2" data-supplier-list>
              {data.suppliers
                .filter((s) => !s.archivedAt)
                .map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-2 rounded-xl border border-charcoal/10 px-3 py-2 text-sm" data-supplier-row={s.id}>
                    <span className="min-w-0 break-words font-medium text-charcoal">{s.name}</span>
                    <label className="flex shrink-0 items-center gap-1.5 text-xs text-charcoal/80">
                      <input type="checkbox" checked={s.inStockOrders} disabled={pending} onChange={(e) => run(() => setSupplierInStockOrders(s.id, e.target.checked), e.target.checked ? `“${s.name}” now shows in Stock Orders.` : `“${s.name}” is hidden from Stock Orders. Its history is kept.`)} data-in-stock-orders />
                      Use in Stock Orders
                    </label>
                  </li>
                ))}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
