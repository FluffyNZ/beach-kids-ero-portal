import { getStocktakeHome } from "@/lib/data/stocktake";
import { StocktakeHomeView } from "@/components/stock-orders/stocktake/home";
import { StocktakeSetupNeeded } from "@/components/stock-orders/stocktake/shared";

export const metadata = { title: "Stocktake" };

export const dynamic = "force-dynamic";

/** Stocktake: what we physically counted on a particular date. */
export default async function StocktakePage() {
  const data = await getStocktakeHome();
  if (data.setupNeeded) return <StocktakeSetupNeeded />;
  return <StocktakeHomeView data={data} />;
}
