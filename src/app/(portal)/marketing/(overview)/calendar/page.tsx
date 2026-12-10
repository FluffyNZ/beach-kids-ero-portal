import { redirect } from "next/navigation";

export const metadata = { title: "Marketing planner" };

// The calendar is now the Month view of Planner.
export default function MarketingCalendarRedirect({ searchParams }: { searchParams: { month?: string } }) {
  const month = searchParams.month && /^\d{4}-\d{2}$/.test(searchParams.month) ? `&month=${searchParams.month}` : "";
  redirect(`/marketing/planner?view=month${month}`);
}
