import { getStockOverview, getSupplierNames } from "@/lib/data/stock-orders";
import { isAuthorisedManagement } from "@/lib/data/profiles";
import { nzTodayDateString } from "@/lib/utils";
import { StockOverview } from "@/components/stock-orders/stock-overview";
import { StockSetupNeeded } from "@/components/stock-orders/setup-needed";

export const metadata = { title: "Suppliers" };

export const dynamic = "force-dynamic";

export default async function StockSuppliersPage({ searchParams }: { searchParams: { archived?: string } }) {
  const [overview, canManage, names] = await Promise.all([getStockOverview(), isAuthorisedManagement(), getSupplierNames()]);
  if (overview.setupNeeded) return <StockSetupNeeded />;

  return (
    <StockOverview
      active={overview.active}
      archived={overview.archived}
      error={overview.error}
      canManage={canManage}
      existingNames={names}
      todayNz={nzTodayDateString()}
      showArchived={searchParams.archived === "1"}
    />
  );
}
