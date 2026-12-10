import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { getStocktake } from "@/lib/data/stocktake";
import { StocktakeReview } from "@/components/stock-orders/stocktake/review";
import { StocktakeFrame, StocktakeSetupNeeded, Notice } from "@/components/stock-orders/stocktake/shared";

export const metadata = { title: "Stocktake review" };

export const dynamic = "force-dynamic";

/** Before finishing: what was counted, what was skipped, what's below target. */
export default async function StocktakeReviewPage({ params }: { params: { id: string } }) {
  const data = await getStocktake(params.id);
  if (data.setupNeeded) return <StocktakeSetupNeeded />;
  if (data.notFound) notFound();
  if (data.stocktake.status !== "in_progress") redirect(`/stock-orders/stocktake/${params.id}`);
  return (
    <StocktakeFrame
      actions={
        <Link href={`/stock-orders/stocktake/${params.id}`} className="btn-secondary">
          ← Back to the walk
        </Link>
      }
    >
      {data.error && <Notice tone="error">{data.error}</Notice>}
      <StocktakeReview stocktake={data.stocktake} lines={data.lines} additions={data.additions} current={data.current} canManage={data.canManage} />
    </StocktakeFrame>
  );
}
