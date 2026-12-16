import Link from "next/link";
import { EmailPage } from "@/components/email/email-page";
import { TemplateLibrary } from "@/components/email/template-library";
import { CERTIFICATE_CHOOSER } from "@/lib/certificates/constants";
import { certificateAdmin } from "@/lib/data/certificate-renewals";
import { getEmailTemplates } from "@/lib/data/email";

export const metadata = { title: "Email templates" };

export const dynamic = "force-dynamic";

export default async function EmailTemplatesPage() {
  const [templates, admin] = await Promise.all([getEmailTemplates(), certificateAdmin()]);
  return (
    <EmailPage title="Templates" description="Ready-made emails for families and staff. Preview one, then use it to start an email.">
      {admin && (
        <Link href={CERTIFICATE_CHOOSER} className="flex flex-wrap items-center gap-3 rounded-2xl border border-charcoal/10 bg-white p-4 hover:border-lilac-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-700">
          <span aria-hidden="true" className="h-14 w-20 shrink-0 rounded-xl bg-cover bg-[position:80%_center]" style={{ backgroundImage: "url(/email/banner-sunrise.jpg)" }} />
          <span className="min-w-[10rem] flex-1">
            <span className="block font-medium text-charcoal">Practising certificate renewal</span>
            <span className="block text-sm text-charcoal/70">A staff reminder with the expiry date and Teaching Council links.</span>
          </span>
          <span className="text-sm font-medium text-lilac-700">Choose a teacher →</span>
        </Link>
      )}
      <TemplateLibrary templates={templates} />
    </EmailPage>
  );
}
