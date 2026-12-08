import { PageHeader } from "@/components/ui/page-header";

/** Shown until migration 0068 has been run in Supabase. */
export function StockSetupNeeded() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
      <PageHeader title="Stock Orders" />
      <div role="alert" className="card px-5 py-4 text-sm text-charcoal">
        <p className="font-medium">Stock Orders needs a database update before it can be used.</p>
        <p className="mt-1 text-charcoal/70">
          Run migration 0068 (supabase/migrations/0068_stock_suppliers_and_orders.sql) in the Supabase SQL editor, then refresh this page.
        </p>
      </div>
    </div>
  );
}
