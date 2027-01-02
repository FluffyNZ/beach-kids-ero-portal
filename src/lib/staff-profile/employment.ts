// Staff profile redesign, stage 2 (Employment details): small display rules.
// Pure, so they can be unit tested. None of these change what's stored.

/** "021 555 0101" → "021 ••• ••01": the first three and last two digits stay,
 * the rest are hidden, spacing kept. Short numbers are fully hidden but two. */
export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "").length;
  if (digits === 0) return "•••";
  let seen = 0;
  return phone
    .trim()
    .split("")
    .map((ch) => {
      if (!/\d/.test(ch)) return ch;
      seen += 1;
      const keepStart = digits > 6 ? 3 : 0;
      return seen <= keepStart || seen > digits - 2 ? ch : "•";
    })
    .join("");
}

export const MASKED_DATE = "•• / •• / ••••";

function monthsBetween(from: string, to: string): number {
  const [y1, m1, d1] = from.split("-").map(Number);
  const [y2, m2, d2] = to.split("-").map(Number);
  return (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0);
}

/** "3 years at Beach Kids", "8 months at Beach Kids", "Started this month",
 * "Starts 5 January 2027"; for someone who has left, the time they were here. */
export function tenureText(start: string | null, today: string, end: string | null, centre = "Beach Kids"): string | null {
  if (!start) return null;
  if (start > today) {
    const [y, m, d] = start.split("-").map(Number);
    return `Starts ${new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-NZ", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}`;
  }
  const until = end && end < today ? end : today;
  const months = Math.max(0, monthsBetween(start, until));
  const left = Boolean(end && end < today);
  if (months < 1) return left ? `Less than a month at ${centre}` : "Started this month";
  const years = Math.floor(months / 12);
  const text = years >= 1 ? `${years} ${years === 1 ? "year" : "years"}` : `${months} ${months === 1 ? "month" : "months"}`;
  return `${text} at ${centre}`;
}

export type RoleForm = { role: string; roomId: string; isRelief: boolean; contractType: string; minHours: string; startDate: string; endDate: string; rosterName: string };

/** The same checks the Edit profile drawer makes for these fields. */
export function checkRoleForm(f: RoleForm): string | null {
  if (f.minHours !== "" && (Number.isNaN(Number(f.minHours)) || Number(f.minHours) < 0)) return "Contracted hours must be 0 or more.";
  if (f.startDate && f.endDate && f.endDate < f.startDate) return "The end date is before the start date.";
  return null;
}

export type ContactForm = { email: string; mobile: string; dateOfBirth: string };

export function checkContactForm(f: ContactForm, today: string): string | null {
  const email = f.email.trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return "Check the email address.";
  if (f.dateOfBirth && f.dateOfBirth > today) return "The date of birth is in the future.";
  return null;
}

export type EmergencyForm = { name: string; relationship: string; phone: string };

export function checkEmergencyForm(f: EmergencyForm): string | null {
  if (!f.name.trim() && (f.phone.trim() || f.relationship.trim())) return "Add the emergency contact's name.";
  return null;
}
