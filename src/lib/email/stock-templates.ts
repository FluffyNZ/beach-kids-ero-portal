// The generic starter templates Earlydesk was set up with (Email → Templates
// redesign). They're kept in the database, so drafts, history, reminders,
// enquiry replies and old links that use them still work; they're just not
// offered any more for browsing, searching or starting a new message.
//
// Reversible: take a key out of STOCK_TEMPLATE_KEYS and it shows again.
//
// Only an UNEDITED starter is hidden: one that has never been saved through
// Earlydesk (no updated_by) and whose updated time is still its created time.
// A starter the centre has changed keeps showing, and is listed in the
// handover for Ethan to decide. Never decided by age, name or HTML alone.

export const STOCK_TEMPLATE_KEYS = [
  "absence_checkin",
  "birthday_wishes",
  "event_reminder",
  "familyboost_documents",
  "familyboost_info",
  "farewell",
  "missing_paperwork",
  "new_enquiry",
  "payment_reminder",
  "room_transition",
  "session_changes",
  "settling_visits",
  "starting_soon",
  "turning_three",
  "welcome",
  "winz_renewal",
] as const;

const STOCK = new Set<string>(STOCK_TEMPLATE_KEYS);

export type TemplateOrigin = { key: string; created_at?: string | null; updated_at?: string | null; updated_by?: string | null; design?: unknown };

/** An original starter, never changed by the centre. */
export function isUneditedStarter(t: TemplateOrigin): boolean {
  if (!STOCK.has(t.key) || t.design) return false;
  if (t.updated_by) return false;
  if (!t.created_at || !t.updated_at) return false;
  return new Date(t.updated_at).getTime() === new Date(t.created_at).getTime();
}

/** A starter the centre has edited: kept on show, and worth a look. */
export function isEditedStarter(t: TemplateOrigin): boolean {
  return STOCK.has(t.key) && !t.design && !isUneditedStarter(t);
}

/** The keys a design or workflow row in Templates already stands for (not listed twice). */
export const WORKFLOW_TEMPLATE_KEYS = new Set<string>([
  "welcome_design",
  "first_visit_design",
  "christmas_holiday_hours_design",
  "settling_update_design",
  "birthday_design",
  "staff_birthday_design",
  "pay_parity_progress_design",
  "pay_parity_step_design",
  "certificate_renewal_design",
  "first_aid_booking",
  "sign_in_code_email",
]);
