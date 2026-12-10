import { getStocktakeSetup } from "@/lib/data/stocktake";
import { StocktakeSetupView } from "@/components/stock-orders/stocktake/setup";
import { StocktakeSetupNeeded } from "@/components/stock-orders/stocktake/shared";

export const metadata = { title: "Stocktake setup" };

export const dynamic = "force-dynamic";

/** Categories, locations and which stock-list items are counted. */
export default async function StocktakeSetupPage() {
  const data = await getStocktakeSetup();
  if (data.setupNeeded) return <StocktakeSetupNeeded />;
  return <StocktakeSetupView data={data} />;
}
