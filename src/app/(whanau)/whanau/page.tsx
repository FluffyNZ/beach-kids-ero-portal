import Link from "next/link";
import { getWhanauHome } from "@/lib/data/whanau";
import { FamilyNotice } from "@/components/whanau/family-notice";

export const metadata = { title: "Family app" };

export const dynamic = "force-dynamic";

function Message({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-charcoal/10 bg-white px-5 py-6" data-family-message>
      <h1 className="text-xl font-semibold text-charcoal">{title}</h1>
      <div className="mt-2 text-sm text-charcoal/80">{children}</div>
    </section>
  );
}

export default async function WhanauHomePage() {
  const home = await getWhanauHome();
  if (home.state === "not_family") {
    return (
      <Message title="This is the family app">
        <p>It&apos;s for families the centre has invited. </p>
        <p className="mt-2">
          <Link href="/dashboard" className="font-medium text-lilac-700 underline-offset-2 hover:underline">
            Back to Earlydesk
          </Link>
        </p>
      </Message>
    );
  }
  if (home.state === "not_ready") return <Message title="Not switched on yet">The family app isn&apos;t ready yet. Please check back later.</Message>;
  if (home.state === "app_off") return <Message title={`Kia ora ${home.name}`}>The family app isn&apos;t open at the moment. Please check back later, or contact the centre.</Message>;
  if (!home.noticeSeen) return <FamilyNotice />;
  return (
    <div className="flex flex-col gap-5" data-family-home>
      <h1 className="text-2xl font-semibold tracking-tight text-charcoal">Kia ora</h1>
      {home.children.length === 0 ? (
        <Message title="No tamariki linked right now">If you think this is a mistake, please contact the centre.</Message>
      ) : (
        <ul className="flex flex-col gap-3" data-family-children>
          {home.children.map((c) => (
            <li key={c.id} className="rounded-2xl border border-charcoal/10 bg-white px-5 py-4">
              <p className="text-lg font-semibold text-charcoal">{c.firstName}</p>
              <p className="text-sm text-charcoal/70">{c.roomName ?? "Beach Kids"}</p>
            </li>
          ))}
        </ul>
      )}
      <p className="rounded-2xl border border-dashed border-charcoal/15 px-5 py-4 text-sm text-charcoal/70">
        Photos and updates will appear here once the centre starts sharing them. The centre chooses what&apos;s shared, and checks every photo first.
      </p>
      <p className="text-xs text-charcoal/60">
        Signed in as {home.email}. To change your details or stop using the app, please contact the centre.
      </p>
    </div>
  );
}
