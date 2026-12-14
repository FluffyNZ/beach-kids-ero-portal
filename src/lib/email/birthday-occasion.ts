// Is this email a birthday email? Used when scheduling (to suggest 8:00am on
// the birthday and link the email to that birthday, so Home shows it and a
// second one can't be prepared) and when a birthday template is opened for
// one child or staff member. Pure and client-safe.

export const BIRTHDAY_TEMPLATE_KEYS = ["birthday_wishes", "birthday_design", "staff_birthday_design"] as const;

export function looksLikeBirthdayEmail(input: { templateKey: string | null; templateReminderDefault?: string | null; subject: string; reminderKind?: string | null }): boolean {
  if (input.reminderKind) return input.reminderKind === "birthday";
  if (input.templateKey && (BIRTHDAY_TEMPLATE_KEYS as readonly string[]).includes(input.templateKey)) return true;
  if (input.templateReminderDefault === "birthday") return true;
  return /\{\{\s*turning_age\s*\}\}/.test(input.subject) || /\bbirthday\b/i.test(input.subject);
}

const firstWord = (name: string | null | undefined) => (name ?? "").trim().split(/\s+/)[0] || null;
export const occasionName = firstWord;
