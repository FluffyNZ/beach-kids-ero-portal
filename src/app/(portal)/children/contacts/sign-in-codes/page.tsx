import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import { SignInCodes } from "@/components/children/sign-in-codes";
import { getSignInCodePage } from "@/lib/data/sign-in-codes";

export const metadata = { title: "Sign-in codes" };
export const dynamic = "force-dynamic";

// Children → Sign-in codes (0145): each parent's and caregiver's personal
// four-digit code for signing children in and out. Admin logins only.
export default async function SignInCodesPage() {
  const data = await getSignInCodePage();
  const note = (text: string, attr: string) => <p className="rounded-xl border border-charcoal/10 bg-white px-4 py-3 text-sm text-charcoal" {...{ [attr]: "" }}>{text}</p>;
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <PageHeader
        title="Sign-in codes"
        description="Each adult's own four-digit code for signing children in and out. One code covers all the children they collect."
        actions={<Link href="/children/contacts/parents" className="btn-secondary">Parents and guardians</Link>}
      />
      {data.state === "not_authorised" && note("Sign-in codes are only available to admin logins.", "data-codes-refused")}
      {data.state === "needs_update" && note("Sign-in codes need the latest database update (0145).", "data-codes-needs-update")}
      {data.state === "error" && note(`Couldn't load: ${data.message}`, "data-codes-error-load")}
      {data.state === "ready" && <SignInCodes adults={data.adults} />}
    </div>
  );
}
