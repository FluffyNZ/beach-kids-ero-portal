import { EmailShell } from "@/components/email/shell/email-shell";
import { TemplateLibrary } from "@/components/email/template-library";
import { getTemplateCatalogue } from "@/lib/data/template-catalogue";

export const metadata = { title: "Email templates" };

export const dynamic = "force-dynamic";

// Email → Templates: the centre's own designed emails and workflows, one row
// each (Practising certificate renewal is the pattern every row follows).
// The old generic starters are hidden from here and from new-message pickers
// (see lib/email/stock-templates.ts), never deleted.
export default async function EmailTemplatesPage() {
  const { entries, templates } = await getTemplateCatalogue();
  return (
    <EmailShell tab="templates">
      <TemplateLibrary entries={entries} templates={templates} />
    </EmailShell>
  );
}
