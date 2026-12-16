import { getInvitation } from "@/lib/actions/family-accept";
import { AcceptInvitation } from "@/components/whanau/accept-invitation";

export const metadata = { title: "Family app invitation" };

export const dynamic = "force-dynamic";

// Opened signed out from an invitation link. Shows who it's for (partly
// hidden) and waits for the family to press Accept; nothing is created first.
export default async function AcceptPage({ searchParams }: { searchParams: { token?: string } }) {
  const token = String(searchParams?.token ?? "");
  const inv = await getInvitation(token);
  return (
    <section className="flex flex-col gap-4 rounded-2xl border border-charcoal/10 bg-white px-5 py-6 text-charcoal" data-invitation={inv.state}>
      <h1 className="text-2xl font-semibold tracking-tight">Beach Kids family app</h1>
      {inv.state === "ok" ? (
        <>
          <p className="text-sm text-charcoal/80">
            Beach Kids has invited <span className="font-medium">{inv.email}</span> to see photos and updates about their tamariki. Accept to set up your login; you&apos;ll choose your own password next.
          </p>
          <AcceptInvitation token={token} />
          <p className="text-xs text-charcoal/60">Not you, or not expecting this? You can close this page, or let the centre know.</p>
        </>
      ) : (
        <p role="alert" className="text-sm text-charcoal/80">
          {inv.message}
        </p>
      )}
    </section>
  );
}
