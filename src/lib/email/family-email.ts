import "server-only";
import { createClient } from "@/lib/supabase/server";
import { getContactFromAddress } from "@/lib/email/resend-client";
import { emailLogoUrl, renderPlainTextEmailBody } from "@/lib/email/template-email";
import { normalizeDesign } from "@/lib/email-design/model";
import { renderDesignEmail } from "@/lib/email-design/render";
import type { EmailAttachment } from "@/lib/types";

const ATTACHMENTS_BUCKET = "email-attachments";

export type FamilyEmailPayload = {
  from: string;
  subject: string;
  html: string;
  /** Plain-text version (design emails). */
  text?: string;
  attachments?: Array<{ filename: string; content: Buffer }>;
};

/** Everything about a family email except who it goes to: sender, subject,
 * the HTML layout and the attachments. Sending for real (sendEmail) and
 * "Send test email" both build the message here, so a test is identical to
 * what a family receives. */
export async function buildFamilyEmail(content: {
  subject: string;
  body: string;
  attachments: EmailAttachment[];
  /** A design email's sections: then the HTML is the design layout. */
  design?: unknown | null;
  previewText?: string | null;
}, client?: ReturnType<typeof createClient>): Promise<FamilyEmailPayload> {
  // The scheduler passes its own (service) client: nobody is logged in then.
  const attachments = await loadAttachments(content.attachments ?? [], client);
  const html = content.design
    ? renderDesignEmail(normalizeDesign(content.design), { subject: content.subject, previewText: content.previewText ?? "", logoUrl: emailLogoUrl() })
    : renderPlainTextEmailBody(content.body);
  return {
    from: getContactFromAddress(),
    subject: content.subject,
    html,
    ...(content.design ? { text: content.body } : {}),
    attachments: attachments.length > 0 ? attachments : undefined,
  };
}

async function loadAttachments(attachments: EmailAttachment[], client?: ReturnType<typeof createClient>): Promise<Array<{ filename: string; content: Buffer }>> {
  if (attachments.length === 0) return [];
  const supabase = client ?? createClient();
  const loaded: Array<{ filename: string; content: Buffer }> = [];
  for (const a of attachments) {
    // A pay parity step letter (0122) is kept in its own admin-only table,
    // not in file storage.
    const letterId = /^pay-parity-letter:([0-9a-f-]{36})$/i.exec(a.storage_path)?.[1];
    if (letterId) {
      const { data: letter } = await (supabase.from("pay_parity_letters") as any).select("file_name, pdf_base64").eq("id", letterId).maybeSingle();
      if (!letter) throw new Error(`Could not load the letter "${a.name}" to send it.`);
      loaded.push({ filename: letter.file_name, content: Buffer.from(String(letter.pdf_base64), "base64") });
      continue;
    }
    const { data, error } = await supabase.storage.from(ATTACHMENTS_BUCKET).download(a.storage_path);
    if (error || !data) throw new Error(`Could not load attachment "${a.name}" to send it: ${error?.message ?? "not found"}`);
    loaded.push({ filename: a.name, content: Buffer.from(await data.arrayBuffer()) });
  }
  return loaded;
}
