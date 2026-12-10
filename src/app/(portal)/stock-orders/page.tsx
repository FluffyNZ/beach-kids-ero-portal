import { redirect } from "next/navigation";
import { getStockWorkspace } from "@/lib/data/stock-orders";
import { isAuthorisedManagement } from "@/lib/data/profiles";
import { OrderList } from "@/components/stock-orders/order-list";
import { StockSetupNeeded } from "@/components/stock-orders/setup-needed";

export const metadata = { title: "Order list" };

export const dynamic = "force-dynamic";

// The shared order list is the default Stock Orders screen. Suppliers (the
// previous front page) now live on their own tab.
export default async function StockOrdersPage({ searchParams }: { searchParams: { archived?: string } }) {
  if (searchParams.archived === "1") redirect("/stock-orders/suppliers?archived=1");
  const [data, canManage] = await Promise.all([getStockWorkspace(), isAuthorisedManagement()]);
  if (data.setupNeeded) return <StockSetupNeeded />;

  return (
    <OrderList
      suppliers={data.suppliers}
      products={data.products}
      items={data.items}
      stockListReady={data.stockListReady}
      canManage={canManage}
      loadError={data.error}
      orderRooms={data.orderRooms}
      roomsReady={data.roomsReady}
    />
  );
}
