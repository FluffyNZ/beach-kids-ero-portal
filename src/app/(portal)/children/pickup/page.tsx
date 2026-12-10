import Link from "next/link";
import { getPickupBoard } from "@/lib/data/child-records";
import { PageHeader } from "@/components/ui/page-header";
import { PickupBoard } from "@/components/children/record/pickup-board";

export const metadata = { title: "Pickup check" };

export const dynamic = "force-dynamic";

// Pickup check for staff: who each enrolled child may be released to, and
// any restriction with the instruction staff must follow. Background notes
// and documents are never shown here.
export default async function PickupPage() {
  const board = await getPickupBoard();
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
      <Link href="/children" className="text-sm font-medium text-lilac-700 underline-offset-4 hover:underline">
        ← Children
      </Link>
      <PageHeader title="Pickup check" description="Only release a child to someone listed as cleared to collect. Anyone with a restriction is shown in red with what to do." />
      {board.ok ? <PickupBoard children={board.children} /> : <p className="card px-5 py-4 text-sm text-charcoal">Couldn&apos;t load the pickup list: {board.error}</p>}
    </div>
  );
}
