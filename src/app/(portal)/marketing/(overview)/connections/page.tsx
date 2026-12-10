import { redirect } from "next/navigation";

export const metadata = { title: "Marketing settings" };

// Connections moved to Marketing settings. Keeps the Meta sign-in's
// "pending" and "error" details so a connection already in progress
// (or a bookmark) still lands in the right place.
export default function MarketingConnectionsRedirect({ searchParams }: { searchParams: { pending?: string; error?: string } }) {
  const q = new URLSearchParams();
  if (searchParams.pending) q.set("pending", searchParams.pending);
  if (searchParams.error) q.set("error", searchParams.error);
  const qs = q.toString();
  redirect(`/marketing/settings${qs ? `?${qs}` : ""}#accounts`);
}
