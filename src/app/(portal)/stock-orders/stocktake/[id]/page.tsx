import { notFound } from "next/navigation";
import Link from "next/link";
import { getStocktake } from "@/lib/data/stocktake";
import { StocktakeWalk } from "@/components/stock-orders/stocktake/walk";
import { StocktakeReview } from "@/components/stock-orders/stocktake/review";
import { StocktakeFrame, StocktakeSetupNeeded, Notice } from "@/components/stock-orders/stocktake/shared";

export const metadata = { title: "Stocktake count" };

export const dynamic = "force-dynamic";

/** A count: the walk while it's in progress, the dated record once finished. */
export default async function StocktakeCountPage({ params }: { params: { id: string } }) {
  const data = await getStocktake(params.id);
  if (data.setupNeeded) return <StocktakeSetupNeeded />;
  if (data.notFound) notFound();
  const back = (
    <Link href="/stock-orders/stocktake" className="btn-secondary">
      ← Stocktake
    </Link>
  );
  return (
    <StocktakeFrame actions={back}>
      {data.error && <Notice tone="error">{data.error}</Notice>}
      {data.stocktake.status === "in_progress" ? (
        <StocktakeWalk stocktake={data.stocktake} lines={data.lines} />
      ) : (
        <StocktakeReview stocktake={data.stocktake} lines={data.lines} additions={data.additions} current={data.current} canManage={data.canManage} />
      )}
    </StocktakeFrame>
  );
}
