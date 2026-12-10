import { notFound } from "next/navigation";
import { getSupplierNames, getSupplierPage } from "@/lib/data/stock-orders";
import { isAuthorisedManagement } from "@/lib/data/profiles";
import { nzTodayDateString } from "@/lib/utils";
import { SupplierView } from "@/components/stock-orders/supplier-view";
import { StockSetupNeeded } from "@/components/stock-orders/setup-needed";

export const metadata = { title: "Supplier stock" };

export const dynamic = "force-dynamic";

// One supplier's list: items first (so a phone opens straight onto them and
// the Add item form), then preparing the order and its order history.
export default async function SupplierStockPage({
  params,
  searchParams,
}: {
  params: { id: string };
  searchParams: { new?: string; order?: string };
}) {
  if (!/^[0-9a-f-]{36}$/i.test(params.id)) notFound();
  const [data, canManage, names] = await Promise.all([getSupplierPage(params.id), isAuthorisedManagement(), getSupplierNames()]);
  if (data.setupNeeded) return <StockSetupNeeded />;
  if (data.notFound) notFound();

  const initialOrderId = searchParams.order && data.orders.some((o) => o.id === searchParams.order) ? searchParams.order : null;

  return (
    <SupplierView
      key={data.supplier.id}
      supplier={data.supplier}
      currentItems={data.currentItems}
      orders={data.orders}
      loadError={data.error}
      canManage={canManage}
      existingNames={names}
      todayNz={nzTodayDateString()}
      justCreated={searchParams.new === "1" && data.currentItems.length === 0}
      initialOrderId={initialOrderId}
    />
  );
}
