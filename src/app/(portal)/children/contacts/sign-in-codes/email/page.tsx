import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import { getCodeEmail, childNamesFor } from "@/lib/sign-in-codes/code-email";
import { SIGN_IN_CODE_PREVIEW, SIGN_IN_CODE_SUBJECT, signInCodeDesign } from "@/lib/email-design/presets";
import { renderDesignEmail } from "@/lib/email-design/render";
import { emailLogoUrl } from "@/lib/email/template-email";
import { getAuthorisedTestAddresses } from "@/lib/email/test-addresses";
import { PIN_HIDDEN } from "@/lib/onboarding/welcome";
import { CodeEmailPrepare } from "@/components/children/code-email-prepare";

export const metadata = { title: "Sign-in code email" };
export const dynamic = "force-dynamic";

// Children → Sign-in codes → Prepare code email: one adult, their own code. Admin logins only.
// The preview shows dots; the code is read only when the email is actually sent.
export default async function CodeEmailPage({ searchParams }: { searchParams: { person?: string } }) {
  const data = searchParams.person ? await getCodeEmail(searchParams.person) : { state: "not_found" as const };
  const back = <Link href="/children/contacts/sign-in-codes" className="btn-secondary">Back to sign-in codes</Link>;
  const note = (text: string, attr: string) => <p className="rounded-xl border border-charcoal/10 bg-white px-4 py-3 text-sm text-charcoal" {...{ [attr]: "" }}>{text}</p>;
  if (data.state !== "ready") {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
        <PageHeader title="Sign-in code email" actions={back} />
        {data.state === "not_authorised" && note("Sign-in code emails are only available to admin logins.", "data-code-email-refused")}
        {data.state === "needs_update" && note("Sign-in codes need the latest database update (0145).", "data-code-email-needs-update")}
        {data.state === "not_found" && note("That person wasn't found.", "data-code-email-missing")}
      </div>
    );
  }
  const f = data.facts;
  const design = signInCodeDesign({ firstName: f.firstName, childNames: childNamesFor(f), shown: PIN_HIDDEN, centre: f.centre });
  const html = renderDesignEmail(design, { subject: SIGN_IN_CODE_SUBJECT, previewText: SIGN_IN_CODE_PREVIEW, logoUrl: emailLogoUrl() });
  const testAddresses = await getAuthorisedTestAddresses().catch(() => [] as string[]);
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
      <PageHeader title={`Sign-in code email: ${f.name}`} description="A short email to one adult with their own code. Nothing is sent until you confirm." actions={back} />
      <CodeEmailPrepare personId={f.personId} name={f.firstName} email={f.email} childNames={childNamesFor(f)} problems={f.problems} html={html} subject={SIGN_IN_CODE_SUBJECT} testAddresses={testAddresses} />
    </div>
  );
}
