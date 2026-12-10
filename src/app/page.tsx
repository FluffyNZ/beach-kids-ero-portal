import type { Metadata } from "next";
import { PublicHome } from "@/components/site/public-home";

// earlydesk.nz for signed-out visitors: the public homepage. Signed-in
// staff never reach this page — middleware sends them straight to
// /dashboard — so it is fully static and reads no cookies or data.
export const dynamic = "force-static";

export const metadata: Metadata = {
  title: { absolute: "Earlydesk · A calmer start to the centre day" },
  description:
    "Earlydesk brings your roster, room checks, tasks and orders into one place, so your team knows who's on and what needs doing.",
};

export default function HomePage() {
  return <PublicHome />;
}
