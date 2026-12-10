import { getPolicyRegister } from "@/lib/data/policies";
import { isAuthorisedManagement } from "@/lib/data/profiles";
import { nzTodayDateString } from "@/lib/utils";
import { isPolicyFilter } from "@/lib/policies/status";
import { PolicyRegister } from "@/components/policies/policy-register";

export const metadata = { title: "Policies" };

export const dynamic = "force-dynamic";

export default async function PoliciesPage({ searchParams }: { searchParams: { q?: string; filter?: string; archived?: string } }) {
  const [{ policies, reviewsReady, error }, canManage] = await Promise.all([getPolicyRegister(), isAuthorisedManagement()]);
  return (
    <PolicyRegister
      policies={policies}
      todayNz={nzTodayDateString()}
      canManage={canManage}
      reviewsReady={reviewsReady}
      loadError={error}
      initial={{ q: searchParams.q ?? "", filter: isPolicyFilter(searchParams.filter) ? searchParams.filter : "", archived: searchParams.archived === "1" }}
    />
  );
}
