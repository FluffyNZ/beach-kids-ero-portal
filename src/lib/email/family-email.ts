import "server-only";
import { createClient } from "@/lib/supabase/server";
import { getContactFromAddress } from "@/lib/email/resend-client";
import { renderPlainTextEmailBody } from "@/lib/email/template-email";
import type { EmailAttachment } from "@/lib/types";

const ATTACHMENTS_BUCKET = "email-attachments";

export type FamilyEmailPayload = {
  from: string;
  subject: string;
  html: string;
  attachments?: Array<{ filename: string; content: Buffer }>;
};

/** Everything about a family email except who it goes to: sender, subject,
 * the HTML layout and the attachments. Sending for real (sendEmail) and
 * "Send test email" both build the message here, so a test is identical to
 * what a family receives. */
export async function buildFamilyEmail(content: { subject: string; body: string; attachments: EmailAttachment[] }): Promise<FamilyEmailPayload> {
  const attachments = await loadAttachments(content.attachments ?? []);
  return {
    from: getContactFromAddress(),
    subject: content.subject,
    html: renderPlainTextEmailBody(content.body),
    attachments: attachments.length > 0 ? attachments : undefined,
  };
}

async function loadAttachments(attachments: EmailAttachment[]): Promise<Array<{ filename: string; content: Buffer }>> {
  if (attachments.length === 0) return [];
  const supabase = createClient();
  const loaded: Array<{ filename: string; content: Buffer }> = [];
  for (const a of attachments) {
    const { data, error } = await supabase.storage.from(ATTACHMENTS_BUCKET).download(a.storage_path);
    if (error || !data) throw new Error(`Could not load attachment "${a.name}" to send it: ${error?.message ?? "not found"}`);
    loaded.push({ filename: a.name, content: Buffer.from(await data.arrayBuffer()) });
  }
  return loaded;
}
