import { isValidDate } from "@/lib/calendar/dates";

// Teaching Council, Budget 2025: the current certificate's expiry, not the
// date the teacher lodges the application, determines the funding window.
// https://teachingcouncil.nz/assets/Files/Fees/FAQs-for-Govt-fees-and-levy-announcement.pdf
export const COUNCIL_FEES = "https://teachingcouncil.nz/en/maintain-my-practising-certificate/role-requirements-and-responsibilities/fees-and-levy-information";
export const FUNDED_NOTE_ID = "cert-fees-funded";

/** Both arguments are New Zealand calendar dates. Never promise an overdue
 * teacher there's nothing to pay: the late fee is not covered. */
export function fundedRenewal(expiry: string, sendDate: string): boolean {
  return isValidDate(expiry) && isValidDate(sendDate)
    && expiry >= "2025-07-01" && expiry <= "2028-06-30" && sendDate <= expiry;
}
