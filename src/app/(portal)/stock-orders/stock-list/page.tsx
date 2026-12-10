import { getStockWorkspace } from "@/lib/data/stock-orders";
import { isAuthorisedManagement } from "@/lib/data/profiles";
import { StockList } from "@/components/stock-orders/stock-list";
import { StockSetupNeeded } from "@/components/stock-orders/setup-needed";

export const metadata = { title: "Stock list" };

export const dynamic = "force-dynamic";

/** The products Beach Kids buys (not a shelf count). */
export default async function StockListPage({ searchParams }: { searchParams?: { add?: string } }) {
  const [data, canManage] = await Promise.all([getStockWorkspace(), isAuthorisedManagement()]);
  if (data.setupNeeded) return <StockSetupNeeded />;

  return (
    <StockList
      suppliers={data.suppliers}
      products={data.products}
      archivedProducts={data.archivedProducts}
      items={data.items}
      stockListReady={data.stockListReady}
      canManage={canManage}
      loadError={data.error}
      startAdding={searchParams?.add === "1"}
    />
  );
}
