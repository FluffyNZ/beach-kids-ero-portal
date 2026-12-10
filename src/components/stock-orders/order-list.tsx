"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { CloseIcon, PlusIcon, TrashIcon } from "@/components/icons";
import { cn } from "@/lib/utils";
import { addProductToOrderList, removeStockItem, setOrderLineRoom, updateStockItemQuantity } from "@/lib/actions/stock-orders";
import {
  CENTRE,
  NO_ROOM,
  combineByProduct,
  groupByRoom,
  orderSections,
  roomBreakdown,
  roomInputOf,
  roomKeyOf,
  roomLabel,
  type OrderSection,
  type RoomKey,
  type RoomRef,
} from "@/lib/stock/rooms";
import { amountLabel, formatQuantity, packDetail, soldAsLabel, unitWord } from "@/lib/stock/format";
import { searchProducts } from "@/lib/stock/search";
import type { StockItem, StockProduct, StockSupplier } from "@/lib/stock/types";
import { StockNav } from "./stock-nav";
import { ProductForm, type ProductSaved } from "./product-form";
import { ProductThumb } from "./product-thumb";
import { estimate, estimateLabel, formatNzd, priceLabel } from "@/lib/stock/price";
import { GST_LABEL } from "@/lib/stock/types";

type Undo = { productId: string; quantity: number; room: RoomKey };
type Notice = { text: string; undo?: Undo } | null;
type ViewMode = "room" | "supplier";
const VIEW_KEY = "earlydesk-order-list-view";

/**
 * The shared order list (the default Stock Orders screen). Room view groups
 * what's needed by room (Tainui, Ohinemuri, Pukewa) and Centre, each with its
 * own + Add item; Supplier view adds the same product up across rooms for
 * ordering, with the room breakdown underneath. Switching views only changes
 * how the list is shown. Adding never sends an order.
 */
export function OrderList({
  suppliers,
  products,
  items,
  stockListReady,
  canManage,
  loadError,
  orderRooms = [],
  roomsReady = false,
}: {
  suppliers: StockSupplier[];
  products: StockProduct[];
  items: StockItem[];
  stockListReady: boolean;
  canManage: boolean;
  loadError: string | null;
  orderRooms?: RoomRef[];
  roomsReady?: boolean;
}) {
  const router = useRouter();
  // Which add panel is open: the main one ("main"), or one section's (its room key).
  const [adding, setAdding] = useState<string | null>(null);
  const [creating, setCreating] = useState<{ name: string; room: RoomKey } | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const [pendingSelect, setPendingSelect] = useState<{ id: string; room: RoomKey | null; panel: string } | null>(null);
  const [view, setView] = useState<ViewMode>("room");
  const sections = useMemo(() => orderSections(orderRooms), [orderRooms]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(VIEW_KEY);
      if (saved === "room" || saved === "supplier") setView(saved);
    } catch {
      /* no storage: default view */
    }
  }, []);
  const effectiveView: ViewMode = roomsReady ? view : "supplier";
  function chooseView(v: ViewMode) {
    setView(v);
    setAdding(null);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* fine */
    }
  }

  const supplierGroups = useMemo(() => {
    const bySupplier = new Map<string, StockItem[]>();
    items.forEach((i) => bySupplier.set(i.supplierId, [...(bySupplier.get(i.supplierId) ?? []), i]));
    return suppliers
      .filter((s) => bySupplier.has(s.id))
      .map((s) => ({ supplier: s, lines: bySupplier.get(s.id)!, products: combineByProduct(bySupplier.get(s.id)!) }));
  }, [items, suppliers]);
  const roomGroups = useMemo(() => groupByRoom(items, orderRooms), [items, orderRooms]);
  const needsRoom = items.filter((i) => roomKeyOf(i) === NO_ROOM).length;
  const productCount = supplierGroups.reduce((n, g) => n + g.products.length, 0);

  async function undoRemove(u: Undo) {
    const res = await addProductToOrderList(u.productId, u.quantity, roomInputOf(u.room) ?? undefined);
    setNotice({ text: res.success ? "Put back on the order list." : res.error });
    if (res.success) router.refresh();
  }

  const lineHandlers = {
    onRemoved: (text: string, undo?: Undo) => setNotice({ text, undo }),
    onError: (text: string) => setNotice({ text }),
    onMessage: (text: string) => setNotice({ text }),
  };

  const panel = (panelKey: string, room: RoomKey | null, lockRoom: boolean) => (
    <AddPanel
      key={`${panelKey}:${pendingSelect?.panel === panelKey ? pendingSelect.id : "search"}`}
      products={products}
      items={items}
      sections={sections}
      rooms={orderRooms}
      roomsReady={roomsReady}
      initialRoom={pendingSelect?.panel === panelKey ? pendingSelect.room ?? room : room}
      lockRoom={lockRoom}
      initialSelectId={pendingSelect?.panel === panelKey ? pendingSelect.id : null}
      onClose={() => {
        setAdding(null);
        setPendingSelect(null);
      }}
      onCreate={(name, chosenRoom) => setCreating({ name, room: chosenRoom })}
      onMessage={(text) => setNotice({ text })}
    />
  );

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 pb-24 sm:pb-6">
      <PageHeader title="Stock Orders" description="One shared order list for Beach Kids. Adding an item never sends an order." />
      <StockNav />

      {!stockListReady && (
        <div role="alert" className="card px-4 py-3 text-sm text-charcoal">
          <p className="font-medium">The stock list needs a database update before items can be added here.</p>
          <p className="mt-1 text-charcoal/70">Run migration 0079 (supabase/migrations/0079_stock_list.sql) in Supabase, then refresh. Supplier lists still work.</p>
        </div>
      )}
      {stockListReady && !roomsReady && (
        <div role="status" className="card px-4 py-3 text-sm text-charcoal" data-rooms-not-ready>
          <p className="font-medium">Room view needs a database update.</p>
          <p className="mt-1 text-charcoal/70">Run migration 0087 (supabase/migrations/0087_order_list_rooms.sql) in Supabase, then refresh. Until then the list is shown by supplier.</p>
        </div>
      )}
      {loadError && (
        <p role="alert" className="rounded-xl bg-status-actionBg px-4 py-3 text-sm text-charcoal">
          {loadError}
        </p>
      )}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="inline-flex self-start rounded-xl border border-charcoal/10 bg-white p-1" role="group" aria-label="Show the order list by">
          {(["room", "supplier"] as const).map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={effectiveView === v}
              disabled={v === "room" && !roomsReady}
              onClick={() => chooseView(v)}
              className={cn(
                "min-h-[40px] rounded-lg px-4 text-sm font-medium transition-colors",
                effectiveView === v ? "bg-lilac-100 text-charcoal" : "text-charcoal/70 hover:bg-charcoal/5 hover:text-charcoal",
                v === "room" && !roomsReady && "opacity-50"
              )}
              data-view={v}
            >
              {v === "room" ? "Room" : "Supplier"}
            </button>
          ))}
        </div>
        {adding !== "main" && (
          <button
            type="button"
            className="btn-primary h-12 w-full justify-center text-base sm:h-11 sm:w-auto"
            onClick={() => setAdding("main")}
            disabled={!stockListReady}
            data-add-to-list
          >
            <PlusIcon className="h-5 w-5" />
            Add item
          </button>
        )}
      </div>

      {adding === "main" && panel("main", null, false)}

      {notice && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-lilac-200 bg-lilac-50 px-4 py-3 text-sm text-charcoal" data-notice>
          <p className="min-w-0 flex-1">{notice.text}</p>
          <div className="flex items-center gap-3">
            {notice.undo && (
              <button type="button" className="font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={() => undoRemove(notice.undo!)}>
                Undo
              </button>
            )}
            <button type="button" className="text-charcoal/70 hover:text-charcoal" onClick={() => setNotice(null)}>
              Dismiss
            </button>
          </div>
        </div>
      )}

      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold text-charcoal">
          On the order list{" "}
          {items.length > 0 && (
            <span className="font-normal text-charcoal/60" data-list-count>
              · {effectiveView === "supplier" ? `${productCount} item${productCount === 1 ? "" : "s"}` : `${items.length} line${items.length === 1 ? "" : "s"}`}
            </span>
          )}
        </h2>
        {roomsReady && needsRoom > 0 && (
          <span className="text-sm font-medium text-status-attention" data-needs-room-count>
            {needsRoom} need{needsRoom === 1 ? "s" : ""} a room
          </span>
        )}
      </div>

      {effectiveView === "room" ? (
        roomGroups.map((sec) => (
          <section
            key={sec.key}
            aria-labelledby={`room-${sec.key}`}
            className={cn("card overflow-hidden", sec.key === NO_ROOM && "border-status-attention/40")}
            data-room-section={sec.label}
          >
            <div className={cn("flex items-center justify-between gap-2 border-b border-charcoal/10 px-4 py-3 sm:px-5", sec.key === NO_ROOM && "bg-status-attentionBg/50")}>
              <div className="min-w-0">
                <h3 id={`room-${sec.key}`} className="text-base font-semibold text-charcoal">
                  {sec.label} <span className="font-normal text-charcoal/60">· {sec.lines.length}</span>
                </h3>
                {sec.key === CENTRE && <p className="text-xs text-charcoal/60">Used across Beach Kids — baking, toilet tissue, hand soap…</p>}
                {sec.key === NO_ROOM && <p className="text-xs text-charcoal/70">Added before rooms, or from the stock list or a stocktake. Choose who each one is for.</p>}
              </div>
              {sec.key !== NO_ROOM && adding !== sec.key && (
                <button type="button" className="btn-secondary h-10 shrink-0 px-3 text-sm" onClick={() => setAdding(sec.key)} disabled={!stockListReady} data-add-in-room={sec.label}>
                  <PlusIcon className="h-4 w-4" />
                  Add item
                </button>
              )}
            </div>
            {adding === sec.key && <div className="border-b border-charcoal/10 p-2 sm:p-3">{panel(sec.key, sec.key, true)}</div>}
            {sec.lines.length === 0 ? (
              <p className="px-4 py-3 text-sm text-charcoal/60 sm:px-5" data-room-empty>
                Nothing for {sec.label} yet.
              </p>
            ) : (
              <ul className="divide-y divide-charcoal/10">
                {sec.lines.map((line) => (
                  <OrderLine
                    key={line.id}
                    line={line}
                    detail={suppliers.find((x) => x.id === line.supplierId)?.name ?? null}
                    roomControl={
                      <RoomControl line={line} sections={sections} quick={sec.key === NO_ROOM} onMessage={lineHandlers.onMessage} onError={lineHandlers.onError} rooms={orderRooms} />
                    }
                    {...lineHandlers}
                  />
                ))}
              </ul>
            )}
          </section>
        ))
      ) : supplierGroups.length === 0 ? (
        <div className="card">
          <EmptyState title="Nothing on the order list" description="Tap + Add item when something’s running low." />
        </div>
      ) : (
        supplierGroups.map(({ supplier, lines, products: combined }) => (
          <section key={supplier.id} aria-labelledby={`grp-${supplier.id}`} className="card overflow-hidden" data-group={supplier.name}>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-charcoal/10 px-4 py-3 sm:px-5">
              <div className="min-w-0">
                <h3 id={`grp-${supplier.id}`} className="text-base font-semibold text-charcoal">
                  {supplier.name} <span className="font-normal text-charcoal/60">· {combined.length}</span>
                </h3>
                <GroupEstimate lines={lines} />
              </div>
              <Link href={`/stock-orders/${supplier.id}#prepare`} className="btn-secondary px-3 py-1.5 text-sm" data-prepare={supplier.name}>
                Prepare order
              </Link>
            </div>
            <ul className="divide-y divide-charcoal/10">
              {combined.map((c) =>
                c.lines.length === 1 ? (
                  <OrderLine key={c.key} line={c.lines[0]} detail={roomsReady ? roomLabel(roomKeyOf(c.lines[0]), orderRooms) ?? "Needs a room" : null} {...lineHandlers} />
                ) : (
                  <li key={c.key} className="px-4 py-3 sm:px-5" data-combined={c.itemName}>
                    <div className="flex items-start gap-3">
                      <ProductThumb src={c.lines[0].photoUrl} size="sm" className="hidden min-[380px]:flex" />
                      <div className="min-w-0 flex-1">
                        <p className="break-words text-base font-medium text-charcoal">
                          {c.itemName} <span className="font-semibold">— {amountLabel(c.total, c.unit)} total</span>
                        </p>
                        <p className="text-sm text-charcoal/70" data-breakdown>
                          {roomBreakdown(c.lines, orderRooms)}
                        </p>
                        <ul className="mt-1.5 flex flex-col divide-y divide-charcoal/5 rounded-xl bg-canvas">
                          {c.lines.map((l) => (
                            <OrderLine key={l.id} line={l} compact detail={roomLabel(roomKeyOf(l), orderRooms) ?? "Needs a room"} {...lineHandlers} />
                          ))}
                        </ul>
                      </div>
                    </div>
                  </li>
                )
              )}
            </ul>
          </section>
        ))
      )}

      <p className="text-sm text-charcoal/60">
        Room is only who it’s for — it doesn’t change the item’s category on the stock list or where it’s counted in a stocktake. Prepare order sends the supplier one combined
        line per product. Marking an order as placed moves only that supplier’s items into its history.
      </p>

      {creating && (
        <ProductForm
          open
          addToOrder
          initialName={creating.name}
          orderRoom={roomInputOf(creating.room)}
          suppliers={suppliers}
          canManage={canManage}
          onClose={() => setCreating(null)}
          onUseExisting={(id) => {
            const room = creating.room;
            setCreating(null);
            const panelKey = adding ?? "main";
            setPendingSelect({ id, room, panel: panelKey });
            setAdding(panelKey);
          }}
          onSaved={(saved: ProductSaved) => {
            const where = roomLabel(creating.room, orderRooms);
            setCreating(null);
            if (saved.kind === "added") {
              setNotice({ text: `Saved ${saved.name} to the stock list and added ${amountLabel(saved.quantity, saved.unit)}${where ? ` for ${where}` : ""}.${saved.warning ? ` ${saved.warning}` : ""}` });
            }
          }}
        />
      )}
    </div>
  );
}

/** Who a line is for. "Needs a room" lines get one-tap buttons; others a compact Room menu. */
function RoomControl({
  line,
  sections,
  rooms,
  quick,
  onMessage,
  onError,
}: {
  line: StockItem;
  sections: OrderSection[];
  rooms: RoomRef[];
  quick: boolean;
  onMessage: (text: string) => void;
  onError: (text: string) => void;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const current = roomKeyOf(line);

  async function move(key: RoomKey) {
    if (key === current || busy) return;
    setBusy(true);
    try {
      const res = await setOrderLineRoom(line.id, roomInputOf(key));
      if (!res.success) return onError(res.error);
      router.refresh();
      const where = roomLabel(key, rooms) ?? "Needs a room";
      onMessage(res.merged ? `${line.itemName} moved to ${where} and combined with what was already there — now ${amountLabel(res.quantity, line.unit)}.` : `${line.itemName} is now for ${where}.`);
    } catch {
      onError("The room couldn’t be changed. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  if (quick) {
    return (
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={`Choose who ${line.itemName} is for`} data-assign={line.itemName}>
        <span className="mr-0.5 text-xs font-medium text-charcoal/70">For:</span>
        {sections.map((s) => (
          <button key={s.key} type="button" className="min-h-[36px] rounded-full border border-charcoal/15 bg-white px-3 text-sm font-medium text-charcoal hover:bg-lilac-50" disabled={busy} onClick={() => move(s.key)} data-assign-to={s.label}>
            {s.label}
          </button>
        ))}
      </div>
    );
  }
  return (
    <label className="inline-flex items-center gap-1.5 text-xs text-charcoal/70">
      <span>Room</span>
      <select className="rounded-lg border border-charcoal/15 bg-white px-2 py-1 text-sm text-charcoal" value={current} disabled={busy} onChange={(e) => move(e.target.value)} aria-label={`Room for ${line.itemName}`} data-room-select={line.itemName}>
        {sections.map((s) => (
          <option key={s.key} value={s.key}>
            {s.label}
          </option>
        ))}
        {!sections.some((s) => s.key === current) && current !== NO_ROOM && <option value={current}>{roomLabel(current, rooms)}</option>}
        <option value={NO_ROOM}>Needs a room</option>
      </select>
    </label>
  );
}

/** "What do you need?" — search the stock list, choose, set how many, Add. */
function AddPanel({
  products,
  items,
  sections,
  rooms,
  roomsReady,
  initialRoom,
  lockRoom,
  initialSelectId,
  onClose,
  onCreate,
  onMessage,
}: {
  products: StockProduct[];
  items: StockItem[];
  sections: OrderSection[];
  rooms: RoomRef[];
  roomsReady: boolean;
  /** The room this panel adds to (a section's own + Add item), or null to choose. */
  initialRoom: RoomKey | null;
  lockRoom: boolean;
  initialSelectId: string | null;
  onClose: () => void;
  onCreate: (name: string, room: RoomKey) => void;
  onMessage: (text: string) => void;
}) {
  const uid = useId();
  const router = useRouter();
  const searchRef = useRef<HTMLInputElement>(null);
  const qtyRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [selected, setSelected] = useState<StockProduct | null>(() => products.find((p) => p.id === initialSelectId) ?? null);
  const [qtyText, setQtyText] = useState("1");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The room stays chosen between items, so several things can be added to Tainui in a row.
  const [room, setRoom] = useState<RoomKey | null>(roomsReady ? initialRoom : NO_ROOM);
  const roomName = room ? roomLabel(room, rooms) : null;

  const results = useMemo(() => searchProducts(products, query), [products, query]);
  const linesFor = (productId: string) => items.filter((i) => i.productId === productId);
  const existing = selected && room ? linesFor(selected.id).find((l) => roomKeyOf(l) === room) ?? null : null;
  const elsewhere = selected ? linesFor(selected.id).filter((l) => roomKeyOf(l) !== room) : [];

  useEffect(() => {
    if (selected) choose(selected);
    else searchRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function choose(p: StockProduct) {
    setSelected(p);
    setError(null);
    setQtyText("1");
    setTimeout(() => {
      qtyRef.current?.focus();
      qtyRef.current?.select();
    }, 0);
  }

  function reset() {
    setSelected(null);
    setQuery("");
    setActive(0);
    setQtyText("1");
    setTimeout(() => searchRef.current?.focus(), 0);
  }

  async function add(e?: React.FormEvent) {
    e?.preventDefault();
    if (!selected || saving) return;
    if (!room) {
      setError("Choose who it’s for: a room or Centre.");
      return;
    }
    const q = Number(qtyText);
    if (!Number.isFinite(q) || q < 1 || q > 9999) {
      setError("Enter a quantity from 1 to 9,999.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      // Same product, same room: adds to that line. Another room: its own line.
      const res = await addProductToOrderList(selected.id, q, roomInputOf(room) ?? undefined);
      if (!res.success) return setError(res.error);
      const forWhom = roomName ? ` for ${roomName}` : "";
      onMessage(
        res.combined
          ? `Added ${amountLabel(q, selected.orderUnit)} more ${selected.name}${forWhom} — now ${amountLabel(res.quantity, selected.orderUnit)}.`
          : `Added ${amountLabel(q, selected.orderUnit)} of ${selected.name}${forWhom} (${selected.supplierName}).`
      );
      router.refresh();
      reset();
    } catch {
      setError("That couldn’t be saved. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  function onSearchKey(e: React.KeyboardEvent<HTMLInputElement>) {
    const createIndex = results.length; // the "Create …" option comes last
    const max = query.trim() ? createIndex : results.length - 1;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(max, a + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (results[active]) choose(results[active]);
      else if (query.trim()) {
        if (!room) setError("Choose who it’s for first: a room or Centre.");
        else onCreate(query.trim(), room);
      }
    } else if (e.key === "Escape") {
      if (query) setQuery("");
      else onClose();
    }
  }

  const listId = `${uid}-results`;
  const optionId = (i: number) => `${uid}-opt-${i}`;

  return (
    <section aria-label="Add to order list" className="card overflow-hidden border-lilac-200 shadow-cardHover" data-add-panel={lockRoom ? roomName ?? "" : "main"}>
      <div className="flex items-center justify-between gap-2 border-b border-charcoal/10 px-4 py-2.5 sm:px-5">
        <h2 className="text-base font-semibold text-charcoal">{lockRoom && roomName ? `Add to ${roomName}` : "Add to order list"}</h2>
        <button type="button" className="rounded-lg p-2 text-charcoal/60 hover:bg-charcoal/5 hover:text-charcoal" onClick={onClose} aria-label="Done adding" data-close-add>
          <CloseIcon className="h-4 w-4" />
        </button>
      </div>
      {roomsReady && !lockRoom && (
        <fieldset className="border-b border-charcoal/10 px-4 py-3 sm:px-5" data-room-choice>
          <legend className="mb-1.5 text-sm font-medium text-charcoal">Who is it for?</legend>
          <div className="flex flex-wrap gap-2">
            {sections.map((sec) => (
              <button
                key={sec.key}
                type="button"
                aria-pressed={room === sec.key}
                onClick={() => {
                  setRoom(sec.key);
                  setError(null);
                }}
                className={cn("min-h-[44px] rounded-full border px-4 text-sm font-medium", room === sec.key ? "border-charcoal bg-charcoal text-white" : "border-charcoal/15 bg-white text-charcoal hover:bg-lilac-50")}
                data-choose-room={sec.label}
              >
                {sec.label}
              </button>
            ))}
          </div>
        </fieldset>
      )}

      {!selected ? (
        <div className="px-4 py-4 sm:px-5">
          <label htmlFor={`${uid}-need`} className="mb-1.5 block text-sm font-medium text-charcoal">
            What do you need?
          </label>
          <input
            ref={searchRef}
            id={`${uid}-need`}
            name="what_do_you_need"
            type="search"
            role="combobox"
            aria-expanded={query.trim().length > 0}
            aria-controls={listId}
            aria-activedescendant={query.trim() ? optionId(active) : undefined}
            aria-autocomplete="list"
            autoComplete="off"
            enterKeyHint="search"
            className="input h-12 text-base"
            placeholder="Start typing, e.g. gloves"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={onSearchKey}
            data-need-search
          />
          {query.trim() && (
            <ul id={listId} role="listbox" aria-label="Matching stock items" className="mt-2 overflow-hidden rounded-xl border border-charcoal/10" data-results>
              {results.map((p, i) => {
                const mine = room ? linesFor(p.id).find((l) => roomKeyOf(l) === room) : undefined;
                return (
                  <li key={p.id} id={optionId(i)} role="option" aria-selected={i === active}>
                    <button
                      type="button"
                      onClick={() => choose(p)}
                      onMouseEnter={() => setActive(i)}
                      className={cn("flex w-full items-center gap-3 border-b border-charcoal/5 px-3 py-2.5 text-left", i === active ? "bg-lilac-50" : "hover:bg-lilac-50/60")}
                      data-result={`${p.name} · ${soldAsLabel(p.orderUnit, p.packQuantity, p.packItem)} · ${p.supplierName}`}
                    >
                      <ProductThumb src={p.photoUrl} size="sm" />
                      <span className="flex min-w-0 flex-1 flex-col items-start gap-0.5">
                      <span className="text-base font-medium text-charcoal">
                        {p.name} <span className="font-normal text-charcoal/60">· {soldAsLabel(p.orderUnit, p.packQuantity, p.packItem)} · {p.supplierName}</span>
                      </span>
                      {(p.supplierProductName || p.productCode) && (
                        <span className="text-xs text-charcoal/60">{[p.supplierProductName, p.productCode ? `Code ${p.productCode}` : null].filter(Boolean).join(" · ")}</span>
                      )}
                      <span className={cn("text-xs", p.priceNzd === null || p.priceNzd === undefined ? "text-charcoal/50" : "text-charcoal/80")} data-result-price>
                        {priceLabel(p.priceNzd, p.orderUnit)}
                      </span>
                      {mine && <span className="text-xs font-medium text-status-attention">Already on the list{roomName ? ` for ${roomName}` : ""}: {amountLabel(mine.quantity, mine.unit)}</span>}
                      </span>
                    </button>
                  </li>
                );
              })}
              <li id={optionId(results.length)} role="option" aria-selected={active === results.length}>
                <button
                  type="button"
                  onClick={() => (room ? onCreate(query.trim(), room) : setError("Choose who it’s for first: a room or Centre."))}
                  onMouseEnter={() => setActive(results.length)}
                  className={cn("flex w-full items-center gap-2 px-3.5 py-3 text-left text-sm font-medium text-lilac-700", active === results.length ? "bg-lilac-50" : "hover:bg-lilac-50/60")}
                  data-create
                >
                  <PlusIcon className="h-4 w-4" />
                  {results.length === 0 ? `Create “${query.trim()}” and add to order` : `Not here? Create “${query.trim()}” and add to order`}
                </button>
              </li>
            </ul>
          )}
          {!query.trim() && products.length === 0 && (
            <p className="mt-2 text-sm text-charcoal/70">The stock list is empty. Type what you need and you can save it as you add it.</p>
          )}
        </div>
      ) : (
        <form onSubmit={add} className="flex flex-col gap-3 px-4 py-4 sm:px-5" data-qty-form>
          <div className="flex items-start justify-between gap-3">
            <ProductThumb src={selected.photoUrl} size="md" alt={selected.photoUrl ? `Photo of ${selected.name}` : ""} />
            <div className="min-w-0 flex-1">
              <p className="text-base font-semibold text-charcoal" data-selected>
                {selected.name} <span className="font-normal text-charcoal/60">· {soldAsLabel(selected.orderUnit, selected.packQuantity, selected.packItem)} · {selected.supplierName}</span>
              </p>
              {(selected.supplierProductName || selected.productCode) && (
                <p className="text-xs text-charcoal/60">{[selected.supplierProductName, selected.productCode ? `Code ${selected.productCode}` : null].filter(Boolean).join(" · ")}</p>
              )}
              <p className="text-sm text-charcoal/80" data-selected-price>
                {selected.priceNzd === null || selected.priceNzd === undefined ? "Price not set" : `${priceLabel(selected.priceNzd, selected.orderUnit)} · ${GST_LABEL[selected.priceGst ?? "unknown"]}`}
              </p>
              {existing && (
                <p className="mt-1 text-sm font-medium text-status-attention" data-already>
                  {roomName} already has {amountLabel(existing.quantity, existing.unit)}. This adds to it.
                </p>
              )}
              {elsewhere.length > 0 && (
                <p className="mt-1 text-xs text-charcoal/70" data-elsewhere>
                  Also on the list: {roomBreakdown(elsewhere, rooms)}
                </p>
              )}
            </div>
            <button type="button" className="shrink-0 text-sm font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={reset}>
              Change
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor={`${uid}-qty`} className="sr-only">
              How many
            </label>
            <button type="button" className="btn-secondary h-12 w-12 p-0 text-xl" aria-label="One fewer" onClick={() => setQtyText(String(Math.max(1, (Number(qtyText) || 1) - 1)))}>
              −
            </button>
            <input
              ref={qtyRef}
              id={`${uid}-qty`}
              name="quantity"
              inputMode="numeric"
              enterKeyHint="done"
              className="input h-12 w-20 text-center text-lg"
              value={qtyText}
              onChange={(e) => setQtyText(e.target.value.replace(/[^\d.]/g, ""))}
              data-qty
            />
            <button type="button" className="btn-secondary h-12 w-12 p-0 text-xl" aria-label="One more" onClick={() => setQtyText(String(Math.min(9999, (Number(qtyText) || 0) + 1)))}>
              +
            </button>
            <span className="text-base text-charcoal/70" data-unit-label>
              {unitWord(Number(qtyText) || 1, selected.orderUnit)}
            </span>
          </div>
          <p className="text-sm text-charcoal/80" data-estimate>
            {selected.priceNzd === null || selected.priceNzd === undefined
              ? "No price set — it can still be ordered."
              : `Estimated ${formatNzd((Number(qtyText) || 0) * selected.priceNzd)} ${GST_LABEL[selected.priceGst ?? "unknown"]}`}
          </p>
          {error && (
            <p role="alert" className="rounded-xl bg-status-actionBg px-3.5 py-2.5 text-sm text-charcoal">
              {error}
            </p>
          )}
          <div className="flex gap-2">
            <button type="submit" className="btn-primary h-12 flex-1 justify-center text-base sm:flex-none" disabled={saving || !room} data-add>
              {saving
                ? "Saving…"
                : !room
                  ? "Choose a room first"
                  : `Add ${amountLabel(Number(qtyText) || 1, selected.orderUnit)}${roomName ? ` for ${roomName}` : ""}${existing ? ` (→ ${amountLabel(Math.round((existing.quantity + (Number(qtyText) || 1)) * 100) / 100, selected.orderUnit)})` : ""}`}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

/** One line: name, amount, − / + and remove (from today's list only). */
function OrderLine({
  line,
  detail = null,
  roomControl = null,
  compact = false,
  onRemoved,
  onError,
}: {
  line: StockItem;
  /** Supplier name (Room view) or room (Supplier view). */
  detail?: string | null;
  roomControl?: React.ReactNode;
  /** A room's share inside a combined product (Supplier view). */
  compact?: boolean;
  onRemoved: (text: string, undo?: Undo) => void;
  onError: (text: string) => void;
  onMessage?: (text: string) => void;
}) {
  const router = useRouter();
  const [qty, setQty] = useState(line.quantity);
  const [saving, setSaving] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!timer.current && !saving) setQty(line.quantity);
  }, [line.quantity]); // eslint-disable-line react-hooks/exhaustive-deps

  function change(next: number) {
    const q = Math.max(1, Math.min(9999, Math.round(next * 100) / 100));
    setQty(q);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      timer.current = null;
      setSaving(true);
      try {
        const res = await updateStockItemQuantity(line.id, q);
        if (!res.success) {
          setQty(line.quantity);
          onError(res.error);
        } else router.refresh();
      } finally {
        setSaving(false);
      }
    }, 500);
  }

  async function remove() {
    const res = await removeStockItem(line.id);
    if (!res.success) return onError(res.error);
    router.refresh();
    onRemoved(
      line.productId
        ? `Removed ${line.itemName} from the order list. It’s still on the stock list.`
        : `Removed ${line.itemName} from the order list.`,
      line.productId ? { productId: line.productId, quantity: line.quantity, room: roomKeyOf(line) } : undefined
    );
  }

  if (compact) {
    return (
      <li className="flex items-center gap-2 px-3 py-1.5" data-line={line.itemName} data-line-room={detail ?? ""}>
        <p className="min-w-0 flex-1 text-sm text-charcoal">
          <span className="font-medium">{detail}</span>
          <span className="text-charcoal/70"> · {amountLabel(qty, line.unit)}</span>
          {saving && <span className="text-charcoal/50"> · Saving…</span>}
        </p>
        <QtyButtons name={line.itemName} qty={qty} onChange={change} onRemove={remove} small />
      </li>
    );
  }

  return (
    // On a phone the − / + buttons drop under the name rather than squeezing it.
    <li className="flex flex-wrap items-start gap-x-3 gap-y-2 px-4 py-3 sm:px-5" data-line={line.itemName} data-line-room={line.roomLabel ?? ""}>
      <ProductThumb src={line.photoUrl} size="sm" className="mt-0.5 hidden min-[380px]:flex" />
      <div className="min-w-0 flex-1 basis-[13rem]">
        <p className="break-words text-base font-medium text-charcoal">{line.itemName}</p>
        <p className="text-sm text-charcoal/70" data-amount>
          {amountLabel(qty, line.unit)}
          {line.packQuantity ? <span className="text-charcoal/60"> · {packDetail(line.packQuantity, line.packItem)} per {unitWord(1, line.unit)}</span> : null}
          {detail && <span className="text-charcoal/60"> · {detail}</span>}
          {line.productCode && <span className="text-charcoal/50"> · Code {line.productCode}</span>}
          {saving && <span className="text-charcoal/50"> · Saving…</span>}
        </p>
        <p className={cn("text-xs", line.unitPriceNzd === null || line.unitPriceNzd === undefined ? "font-medium text-status-attention" : "text-charcoal/60")} data-line-price>
          {line.unitPriceNzd === null || line.unitPriceNzd === undefined ? "Price not set" : `${formatNzd(qty * line.unitPriceNzd)} (${priceLabel(line.unitPriceNzd, line.unit)})`}
        </p>
      </div>
      <div className="ml-auto">
        <QtyButtons name={line.itemName} qty={qty} onChange={change} onRemove={remove} />
      </div>
      {roomControl && <div className="basis-full min-[380px]:pl-[3.25rem]">{roomControl}</div>}
    </li>
  );
}

function QtyButtons({ name, qty, onChange, onRemove, small = false }: { name: string; qty: number; onChange: (n: number) => void; onRemove: () => void; small?: boolean }) {
  const size = small ? "h-10 w-10" : "h-11 w-11";
  return (
    <div className="flex shrink-0 items-center gap-1">
      <button type="button" className={cn("btn-secondary p-0 text-lg", size)} aria-label={`One fewer ${name}`} onClick={() => onChange(qty - 1)} disabled={qty <= 1} data-minus>
        −
      </button>
      <span className="w-8 text-center text-base font-semibold tabular-nums text-charcoal" aria-live="polite" data-qty-value>
        {formatQuantity(qty)}
      </span>
      <button type="button" className={cn("btn-secondary p-0 text-lg", size)} aria-label={`One more ${name}`} onClick={() => onChange(qty + 1)} data-plus>
        +
      </button>
      <button type="button" className={cn("ml-1 rounded-lg text-charcoal/50 hover:bg-status-actionBg hover:text-status-action", small ? "p-3" : "p-2.5")} aria-label={`Remove ${name} from today’s list`} onClick={onRemove} data-remove>
        <TrashIcon className={small ? "h-4 w-4" : "h-5 w-5"} />
      </button>
    </div>
  );
}

/** "Estimated $49.00 incl. GST · 1 item not priced" for one supplier's lines. */
function GroupEstimate({ lines }: { lines: StockItem[] }) {
  const e = estimate(lines.map((l) => ({ quantity: l.quantity, price: l.unitPriceNzd, gst: l.unitPriceGst })));
  const label = estimateLabel(e);
  if (!label) return null;
  return (
    <p className={cn("text-sm", e.unpriced ? "text-status-attention" : "text-charcoal/70")} data-estimate-group>
      {label}
    </p>
  );
}
