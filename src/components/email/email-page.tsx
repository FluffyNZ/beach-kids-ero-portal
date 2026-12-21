import { EmailShell } from "@/components/email/shell/email-shell";

/** The frame for editors inside Email (Compose, Design): the Email tools,
 * New email and the five views stay in reach above the editor. */
export function EmailPage({
  title,
  description,
  actions,
  children,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <EmailShell tab={null} title={title} description={description}>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      {children}
    </EmailShell>
  );
}
