"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/ui/modal";
import { applySupplierRefresh, checkSupplierProduct, type RefreshApply } from "@/lib/actions/stock-orders";
import { formatNzd } from "@/lib/stock/price";
import type { ProductPageDetails } from "@/lib/stock/product-page";
import { refreshChanges, valuesFrom, type RefreshField } from "@/lib/stock/refresh";
import { GST_LABEL, type StockProduct } from "@/lib/stock/types";

/** Refresh from supplier: reads the saved link, shows what's different, and applies only what's ticked. */
export function RefreshModal({ product, onClose, onDone }: { product: StockProduct; onClose: () => void; onDone: (message: string) => void }) {
  const router = useRouter();
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState<string | null>(null);
  const [details, setDetails] = useState<ProductPageDetails | null>(null);
  const [optionIndex, setOptionIndex] = useState<number | null>(null);
  const [ticked, setTicked] = useState<Set<RefreshField>>(new Set());
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let live = true;
    checkSupplierProduct(product.id)
      .then((res) => {
        if (!live) return;
        if (!res.success) {
          setError(res.error);
          setState("error");
          return;
        }
        setDetails(res.details);
        // With several options, start on the one matching our pack size, if any.
        const match = res.details.options.findIndex((o) => o.unit && o.unit.toLowerCase() === product.orderUnit.toLowerCase());
        setOptionIndex(res.details.options.length > 1 ? (match >= 0 ? match : null) : null);
        setState("ready");
      })
      .catch(() => {
        if (live) {
          setError("The supplier’s page couldn’t be read. Nothing was changed.");
          setState("error");
        }
      });
    return () => {
      live = false;
    };
  }, [product.id, product.orderUnit]);

  const needsOption = Boolean(details && details.options.length > 1 && optionIndex === null);
  const values = useMemo(() => (details && !needsOption ? valuesFrom(details, optionIndex) : null), [details, optionIndex, needsOption]);
  const changes = useMemo(() => (values ? refreshChanges(product, values) : []), [product, values]);
  useEffect(() => setTicked(new Set(changes.filter((c) => c.recommended).map((c) => c.field))), [changes]);

  async function apply() {
    if (!values || !details) return;
    setSaving(true);
    setError(null);
    const a: RefreshApply = {};
    if (ticked.has("supplierProductName")) a.supplierProductName = values.supplierProductName;
    if (ticked.has("productCode")) a.productCode = values.productCode;
    if (ticked.has("orderUnit")) {
      a.orderUnit = values.orderUnit;
      a.packQuantity = values.packQuantity;
      a.packItem = values.packItem;
    }
    if (ticked.has("price") && values.price !== null) a.price = { nzd: values.price, gst: details.gst };
    if (ticked.has("priceChecked")) a.priceChecked = true;
    if (ticked.has("photo")) a.photoUrl = values.image;
    const res = await applySupplierRefresh(product.id, a);
    setSaving(false);
    if (!res.success) return setError(res.error);
    router.refresh();
    onDone(ticked.size ? `Updated ${product.name} from the supplier’s page.${res.warning ? ` ${res.warning}` : ""}` : `Checked ${product.name} — nothing was changed.`);
  }

  return (
    <Modal open onClose={saving ? () => {} : onClose} title={`Refresh ${product.name} from supplier`}>
      <div className="flex flex-col gap-4 text-sm text-charcoal" data-refresh>
        {state === "loading" && <p>Reading the supplier’s page…</p>}
        {state === "error" && (
          <p role="alert" className="rounded-xl bg-status-attentionBg px-3.5 py-2.5">
            {error} Your saved details are unchanged.
          </p>
        )}
        {state === "ready" && details && (
          <>
            {details.options.length > 1 && (
              <fieldset>
                <legend className="mb-1 font-medium">This page has several options — which one do you order?</legend>
                <div className="flex flex-col gap-1">
                  {details.options.map((o, i) => (
                    <label key={i} className="flex items-center gap-2 rounded-lg border border-charcoal/10 px-3 py-2">
                      <input type="radio" name="refresh-option" checked={optionIndex === i} onChange={() => setOptionIndex(i)} />
                      <span className="flex-1">{o.label}</span>
                      <span className="text-charcoal/70">{o.price !== null ? formatNzd(o.price) : "No price shown"}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            {!needsOption && changes.length === 0 && <p className="rounded-xl bg-lilac-50 px-3.5 py-2.5">Everything on the supplier’s page matches what’s saved.</p>}
            {changes.length > 0 && (
              <>
                <p>Tick what to update. Anything left unticked stays as it is.</p>
                <ul className="flex flex-col gap-2" data-changes>
                  {changes.map((c) => (
                    <li key={c.field} className="rounded-xl border border-charcoal/10 p-3" data-change={c.field}>
                      <label className="flex items-start gap-2.5">
                        <input
                          type="checkbox"
                          className="mt-0.5 h-4 w-4"
                          checked={ticked.has(c.field)}
                          onChange={(e) =>
                            setTicked((prev) => {
                              const next = new Set(prev);
                              if (e.target.checked) next.add(c.field);
                              else next.delete(c.field);
                              return next;
                            })
                          }
                        />
                        <span className="min-w-0 flex-1">
                          <span className="font-medium">{c.label}</span>
                          <span className="mt-0.5 block text-charcoal/70">
                            Now: {c.current} → <span className="text-charcoal">{c.proposed}</span>
                          </span>
                          {c.field === "price" && <span className="block text-xs text-charcoal/60">Website says {GST_LABEL[details.gst]}.</span>}
                          {c.caution && <span className="mt-0.5 block text-xs font-medium text-status-attention">{c.caution}</span>}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {details.notes.length > 0 && <p className="text-xs text-charcoal/60">{details.notes.join(" ")}</p>}
            {error && (
              <p role="alert" className="rounded-xl bg-status-actionBg px-3.5 py-2.5">
                {error}
              </p>
            )}
          </>
        )}
        <div className="flex flex-wrap justify-end gap-2 border-t border-charcoal/10 pt-4">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>
            {state === "ready" && changes.length > 0 ? "Cancel" : "Close"}
          </button>
          {state === "ready" && !needsOption && changes.length > 0 && (
            <button type="button" className="btn-primary" onClick={apply} disabled={saving} data-apply>
              {saving ? "Saving…" : ticked.size ? `Apply ${ticked.size} change${ticked.size === 1 ? "" : "s"}` : "Keep everything as it is"}
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}
