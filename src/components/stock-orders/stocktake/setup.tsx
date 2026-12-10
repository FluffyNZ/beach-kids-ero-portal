"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  archiveStockCategory,
  archiveStockLocation,
  createStockCategory,
  createStockLocation,
  moveStockCategory,
  moveStockLocation,
  renameStockCategory,
  renameStockLocation,
  saveTrackedItem,
  type StocktakeResult,
} from "@/lib/actions/stocktake";
import type { SetupProduct, StocktakeSetup } from "@/lib/data/stocktake";
import { COUNT_UNIT_SUGGESTIONS, countLabel, deriveConversion, normUnit, suggestsDecimals } from "@/lib/stock/stocktake";
import { soldAsLabel } from "@/lib/stock/format";
import { cn } from "@/lib/utils";
import { StocktakeFrame, Notice } from "./shared";

type Setup = Extract<StocktakeSetup, { setupNeeded: false }>;
type Entry = { id: string; name: string; sortOrder: number; count: number };

export function StocktakeSetupView({ data }: { data: Setup }) {
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const tracked = data.products.filter((p) => p.tracking?.included);

  return (
    <StocktakeFrame
      description={data.canManage ? "Choose what's counted on a stocktake, where it's kept, and the categories it's grouped in." : "What's counted on a stocktake and where. Only authorised management can change this."}
      actions={
        <Link href="/stock-orders/stocktake" className="btn-secondary">
          ← Stocktake
        </Link>
      }
    >
      {data.error && <Notice tone="error">{data.error}</Notice>}
      {notice && (
        <Notice tone={notice.tone} onDismiss={() => setNotice(null)}>
          {notice.text}
        </Notice>
      )}

      <ItemsSection data={data} onNotice={setNotice} trackedCount={tracked.length} />

      <div className="grid grid-cols-1 gap-4">
        <ListEditor
          title="Where stock is kept"
          description="Storage locations a walk goes through, in walking order. One item can be kept in more than one place."
          kind="location"
          entries={data.locations.map((l) => ({ id: l.id, name: l.name, sortOrder: l.sortOrder, count: l.trackedCount }))}
          countLabel={(n) => `${n} item${n === 1 ? "" : "s"} counted here`}
          canManage={data.canManage}
          actions={{ create: createStockLocation, rename: renameStockLocation, move: moveStockLocation, archive: archiveStockLocation }}
          onNotice={setNotice}
          emptyText="No locations yet — add the places you count, e.g. the storeroom, kitchen or a classroom."
        />
        <ListEditor
          title="Categories"
          description="What kind of item it is — separate from where it's kept. Starting points you can rename, reorder or remove."
          kind="category"
          entries={data.categories.map((c) => ({ id: c.id, name: c.name, sortOrder: c.sortOrder, count: c.productCount }))}
          countLabel={(n) => `${n} item${n === 1 ? "" : "s"}`}
          canManage={data.canManage}
          actions={{ create: createStockCategory, rename: renameStockCategory, move: moveStockCategory, archive: archiveStockCategory }}
          onNotice={setNotice}
          emptyText="No categories yet."
        />
      </div>
    </StocktakeFrame>
  );
}

// --- Items -----------------------------------------------------------------------------------

function ItemsSection({ data, onNotice, trackedCount }: { data: Setup; onNotice: (n: { tone: "ok" | "error"; text: string }) => void; trackedCount: number }) {
  const [q, setQ] = useState("");
  const [show, setShow] = useState<"counted" | "all">(trackedCount ? "counted" : "all");
  const [editing, setEditing] = useState<string | null>(null);
  const catName = new Map(data.categories.map((c) => [c.id, c.name]));
  const locName = new Map(data.locations.map((l) => [l.id, l.name]));

  const list = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return data.products
      .filter((p) => show === "all" || p.tracking?.included)
      .filter((p) => words.every((w) => `${p.name} ${p.supplierName} ${catName.get(p.categoryId ?? "") ?? ""}`.toLowerCase().includes(w)));
  }, [data.products, q, show, catName]);

  return (
    <section className="card overflow-hidden" aria-labelledby="st-items" data-items-section>
      <div className="flex flex-col gap-3 border-b border-charcoal/10 px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="st-items" className="text-base font-semibold text-charcoal">
            Items to count <span className="font-normal text-charcoal/60">· {trackedCount} of {data.products.length} stock items</span>
          </h2>
          <Link href="/stock-orders/stock-list?add=1" className="text-sm font-medium text-lilac-700 underline-offset-4 hover:underline" data-create-in-catalogue>
            + New item on the stock list
          </Link>
        </div>
        {data.products.length > 0 && (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <input type="search" className="input h-11 flex-1 text-base sm:text-sm" placeholder="Find a stock item" aria-label="Find a stock item" value={q} onChange={(e) => setQ(e.target.value)} />
            <div className="flex gap-1 rounded-full bg-canvas p-1 text-sm" role="group" aria-label="Show">
              {(["counted", "all"] as const).map((k) => (
                <button key={k} type="button" aria-pressed={show === k} onClick={() => setShow(k)} className={cn("min-h-[36px] rounded-full px-3", show === k ? "bg-white font-medium shadow-sm" : "text-charcoal/70")} data-show={k}>
                  {k === "counted" ? "Counted" : "All stock items"}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      {data.products.length === 0 ? (
        <div className="px-4 py-5 text-sm text-charcoal/80 sm:px-5" data-no-products>
          <p className="font-medium text-charcoal">The stock list is empty.</p>
          <p className="mt-1">Stocktake counts items from the stock list — there&apos;s no second catalogue. Add items there first, then choose them here.</p>
          <Link href="/stock-orders/stock-list?add=1" className="btn-primary mt-3 inline-flex">
            Add a stock item
          </Link>
        </div>
      ) : list.length === 0 ? (
        <p className="px-4 py-4 text-sm text-charcoal/70 sm:px-5">
          {show === "counted" && !q ? (
            <>
              Nothing is counted yet.{" "}
              <button type="button" className="font-medium text-lilac-700 underline" onClick={() => setShow("all")} data-choose-items>
                Choose stock items
              </button>
            </>
          ) : (
            `No stock items match “${q}”.`
          )}
        </p>
      ) : (
        <ul className="divide-y divide-charcoal/10">
          {list.map((p) =>
            editing === p.id ? (
              <li key={p.id} className="bg-lilac-50/40 px-4 py-3 sm:px-5" data-item-editor={p.name}>
                <TrackedItemForm product={p} data={data} onCancel={() => setEditing(null)} onSaved={(text) => { setEditing(null); onNotice({ tone: "ok", text }); }} />
              </li>
            ) : (
              <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-3 sm:px-5" data-item={p.name} data-tracked={p.tracking?.included ? "yes" : "no"}>
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-charcoal">
                    {p.name} <span className="font-normal text-charcoal/60">· {p.supplierName} · {soldAsLabel(p.orderUnit, p.packQuantity, p.packItem)}</span>
                  </p>
                  <p className="text-sm text-charcoal/70">
                    {p.categoryId ? catName.get(p.categoryId) : "No category"}
                    {p.tracking?.included ? (
                      <>
                        {" · "}Counted in {p.tracking.countUnit}
                        {p.tracking.locationIds.length ? ` · ${p.tracking.locationIds.map((id) => locName.get(id)).filter(Boolean).join(", ")}` : <span className="text-status-action"> · no location yet</span>}
                        {p.tracking.targetQuantity !== null && ` · target ${countLabel(p.tracking.targetQuantity, p.tracking.countUnit)}`}
                      </>
                    ) : (
                      " · Not counted"
                    )}
                  </p>
                </div>
                {data.canManage && (
                  <button type="button" className={p.tracking?.included ? "btn-secondary px-3 py-1.5" : "btn-secondary px-3 py-1.5"} onClick={() => setEditing(p.id)} data-edit-item={p.name}>
                    {p.tracking?.included ? "Edit" : "Include in stocktake"}
                  </button>
                )}
              </li>
            )
          )}
        </ul>
      )}
    </section>
  );
}

function TrackedItemForm({ product: p, data, onCancel, onSaved }: { product: SetupProduct; data: Setup; onCancel: () => void; onSaved: (text: string) => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const t = p.tracking;
  const initialUnit = t?.countUnit ?? (p.packItem ? normUnit(p.packItem) || p.packItem : p.orderUnit);
  const [included, setIncluded] = useState(t ? t.included : true);
  const [unit, setUnit] = useState(initialUnit);
  const [decimals, setDecimals] = useState(t ? t.decimalsAllowed : suggestsDecimals(initialUnit));
  const [target, setTarget] = useState(t?.targetQuantity === null || t?.targetQuantity === undefined ? "" : String(t.targetQuantity));
  const derived = deriveConversion(unit, p.orderUnit, p.packQuantity, p.packItem);
  const [conv, setConv] = useState(t?.countPerOrderUnit != null ? String(t.countPerOrderUnit) : "");
  const [locs, setLocs] = useState<string[]>(t?.locationIds ?? []);
  const [category, setCategory] = useState(p.categoryId ?? "");
  const idp = `ti-${p.id.slice(0, 8)}`;

  const save = () =>
    start(async () => {
      setError(null);
      const res = await saveTrackedItem(p.id, {
        included,
        countUnit: unit,
        decimalsAllowed: decimals,
        targetQuantity: target.trim() === "" ? null : Number(target.replace(",", ".")),
        // Blank: use what the stock list says (worked out at each count), or unknown.
        countPerOrderUnit: conv.trim() === "" ? null : Number(conv.replace(",", ".")),
        locationIds: locs,
        categoryId: category || null,
      });
      if (!res.success) return setError(res.error);
      router.refresh();
      onSaved(included ? `${p.name} will be counted.` : `${p.name} won't be counted (its settings are kept).`);
    });

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-semibold text-charcoal">{p.name}</p>
        <p className="text-sm text-charcoal/70">
          {p.supplierName} · ordered as {soldAsLabel(p.orderUnit, p.packQuantity, p.packItem)}
        </p>
      </div>
      <label className="flex items-center gap-2.5 text-sm font-medium text-charcoal">
        <input type="checkbox" className="h-5 w-5" checked={included} onChange={(e) => setIncluded(e.target.checked)} id={`${idp}-include`} />
        Include in stocktake
      </label>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor={`${idp}-category`}>
            Category
          </label>
          <select id={`${idp}-category`} className="input" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">No category</option>
            {data.categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor={`${idp}-unit`}>
            Counted in
          </label>
          <input
            id={`${idp}-unit`}
            className="input"
            list={`${idp}-units`}
            value={unit}
            maxLength={30}
            onChange={(e) => {
              setUnit(e.target.value);
              if (!t && suggestsDecimals(e.target.value)) setDecimals(true);
            }}
            placeholder="e.g. box, roll, loaf, bottle, kg"
          />
          <datalist id={`${idp}-units`}>
            {COUNT_UNIT_SUGGESTIONS.map((u) => (
              <option key={u} value={u} />
            ))}
          </datalist>
          <p className="mt-1 text-xs text-charcoal/60">What one counted thing is on the shelf.</p>
        </div>
      </div>
      <label className="flex items-center gap-2.5 text-sm text-charcoal">
        <input type="checkbox" className="h-4 w-4" checked={decimals} onChange={(e) => setDecimals(e.target.checked)} id={`${idp}-decimals`} />
        Allow part-amounts (e.g. 2.5 kg or 1.5 litres)
      </label>

      <fieldset>
        <legend className="label">Where it&apos;s counted</legend>
        {data.locations.length === 0 ? (
          <p className="text-sm text-status-action">Add a location below first (e.g. Storeroom).</p>
        ) : (
          <div className="mt-1 flex flex-wrap gap-2">
            {data.locations.map((l) => {
              const on = locs.includes(l.id);
              return (
                <label key={l.id} className={cn("flex min-h-[40px] cursor-pointer items-center gap-2 rounded-full border px-3.5 text-sm", on ? "border-lilac-400 bg-lilac-100 font-medium" : "border-charcoal/15 bg-white")}>
                  <input type="checkbox" className="h-4 w-4" checked={on} onChange={() => setLocs(on ? locs.filter((x) => x !== l.id) : [...locs, l.id])} data-item-location={l.name} />
                  {l.name}
                </label>
              );
            })}
          </div>
        )}
        <p className="mt-1 text-xs text-charcoal/60">Kept in more than one place? Tick each — it&apos;s still one stock item, counted in each place.</p>
      </fieldset>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor={`${idp}-target`}>
            Centre-wide target (optional)
          </label>
          <div className="flex items-center gap-2">
            <input id={`${idp}-target`} className="input" inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="Leave blank if none" />
            <span className="shrink-0 text-sm text-charcoal/70">{unit || "units"}</span>
          </div>
          <p className="mt-1 text-xs text-charcoal/60">The total we like to have across every location.</p>
        </div>
        <div>
          <label className="label" htmlFor={`${idp}-conv`}>
            {unit || "Units"} in one {p.orderUnit} (optional)
          </label>
          <input id={`${idp}-conv`} className="input" inputMode="decimal" value={conv} onChange={(e) => setConv(e.target.value)} placeholder={derived !== null ? `${derived} (from the stock list)` : "Leave blank if unknown"} />
          <p className="mt-1 text-xs text-charcoal/60">
            {derived !== null
              ? `The stock list says one ${p.orderUnit} is ${derived} ${unit}. Leave blank to use that.`
              : `Not known from the stock list. Without it, you'll enter order amounts by hand — nothing is guessed.`}
          </p>
        </div>
      </div>

      {error && <Notice tone="error">{error}</Notice>}
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-ghost" onClick={onCancel} disabled={pending}>
          Cancel
        </button>
        <button type="submit" className="btn-primary" disabled={pending} data-save-item>
          {pending ? "Saving…" : "Save"}
        </button>
      </div>
    </form>
  );
}

// --- Categories and locations ------------------------------------------------------------

function ListEditor({
  title,
  description,
  kind,
  entries,
  countLabel: label,
  canManage,
  actions,
  onNotice,
  emptyText,
}: {
  title: string;
  description: string;
  kind: "category" | "location";
  entries: Entry[];
  countLabel: (n: number) => string;
  canManage: boolean;
  actions: {
    create: (name: string) => Promise<StocktakeResult>;
    rename: (id: string, name: string) => Promise<StocktakeResult>;
    move: (id: string, dir: "up" | "down") => Promise<StocktakeResult>;
    archive: (id: string) => Promise<StocktakeResult>;
  };
  onNotice: (n: { tone: "ok" | "error"; text: string }) => void;
  emptyText: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [newName, setNewName] = useState("");
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);

  const run = (fn: () => Promise<StocktakeResult>, ok: string, after?: () => void) =>
    start(async () => {
      const res = await fn();
      if (!res.success) return onNotice({ tone: "error", text: res.error });
      after?.();
      router.refresh();
      if (ok) onNotice({ tone: "ok", text: ok });
    });

  return (
    <section className="card overflow-hidden" aria-labelledby={`st-${kind}`} data-list-editor={kind}>
      <div className="border-b border-charcoal/10 px-4 py-3 sm:px-5">
        <h2 id={`st-${kind}`} className="text-base font-semibold text-charcoal">
          {title}
        </h2>
        <p className="mt-0.5 text-sm text-charcoal/70">{description}</p>
      </div>
      {entries.length === 0 ? (
        <p className="px-4 py-3 text-sm text-charcoal/70 sm:px-5">{emptyText}</p>
      ) : (
        <ol className="divide-y divide-charcoal/10">
          {entries.map((e, i) => (
            <li key={e.id} className="px-4 py-2.5 sm:px-5" data-entry={e.name}>
              {renaming?.id === e.id ? (
                <form
                  className="flex flex-wrap items-center gap-2"
                  onSubmit={(ev) => {
                    ev.preventDefault();
                    run(() => actions.rename(e.id, renaming.name), `Renamed to “${renaming.name.trim()}”.`, () => setRenaming(null));
                  }}
                >
                  <input className="input h-10 min-w-0 flex-1" aria-label={`New name for ${e.name}`} value={renaming.name} maxLength={60} autoFocus onChange={(ev) => setRenaming({ id: e.id, name: ev.target.value })} data-rename-input />
                  <button type="submit" className="btn-primary px-3 py-1.5" disabled={pending || !renaming.name.trim()}>
                    Save
                  </button>
                  <button type="button" className="btn-ghost px-2 py-1.5" onClick={() => setRenaming(null)}>
                    Cancel
                  </button>
                </form>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-charcoal">{e.name}</p>
                    <p className="text-xs text-charcoal/60">{label(e.count)}</p>
                  </div>
                  {canManage && (
                    <div className="flex items-center gap-1">
                      <button type="button" className="btn-ghost h-9 w-9 p-0" aria-label={`Move ${e.name} up`} disabled={pending || i === 0} onClick={() => run(() => actions.move(e.id, "up"), "")} data-move-up={e.name}>
                        ↑
                      </button>
                      <button type="button" className="btn-ghost h-9 w-9 p-0" aria-label={`Move ${e.name} down`} disabled={pending || i === entries.length - 1} onClick={() => run(() => actions.move(e.id, "down"), "")} data-move-down={e.name}>
                        ↓
                      </button>
                      <button type="button" className="btn-secondary px-3 py-1.5" disabled={pending} onClick={() => setRenaming({ id: e.id, name: e.name })} data-rename={e.name}>
                        Rename
                      </button>
                      {confirmRemove === e.id ? (
                        <>
                          <button type="button" className="btn-secondary border-status-action/40 px-3 py-1.5 text-status-action" disabled={pending} onClick={() => run(() => actions.archive(e.id), `Removed ${e.name}.`, () => setConfirmRemove(null))} data-confirm-remove={e.name}>
                            Remove
                          </button>
                          <button type="button" className="btn-ghost px-2 py-1.5" onClick={() => setConfirmRemove(null)}>
                            Keep
                          </button>
                        </>
                      ) : (
                        <button type="button" className="btn-ghost px-2 py-1.5" disabled={pending} onClick={() => setConfirmRemove(e.id)} data-remove={e.name}>
                          Remove
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
              {confirmRemove === e.id && kind === "category" && e.count > 0 && (
                <p className="mt-1 text-xs text-charcoal/70">Its {e.count} item{e.count === 1 ? "" : "s"} stay on the stock list with no category.</p>
              )}
            </li>
          ))}
        </ol>
      )}
      {canManage && (
        <form
          className="flex gap-2 border-t border-charcoal/10 px-4 py-3 sm:px-5"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => actions.create(newName), `Added ${newName.trim()}.`, () => setNewName(""));
          }}
        >
          <input className="input h-10 min-w-0 flex-1" aria-label={`New ${kind} name`} placeholder={kind === "location" ? "e.g. Storeroom" : "New category"} value={newName} maxLength={60} onChange={(e) => setNewName(e.target.value)} data-new-entry={kind} />
          <button type="submit" className="btn-secondary px-3" disabled={pending || !newName.trim()} data-add-entry={kind}>
            Add
          </button>
        </form>
      )}
    </section>
  );
}
