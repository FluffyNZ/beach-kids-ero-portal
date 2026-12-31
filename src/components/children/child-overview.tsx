import Link from "next/link";
import { Panel } from "@/components/ui/panel";
import { StatusPill } from "@/components/ui/status-pill";
import { EditProfileButton, TabLink } from "./child-profile-shell";
import { formatDate, formatTime } from "@/lib/utils";
import { EMAIL_MESSAGE_STATUS_LABEL, getRoomColorClasses } from "@/lib/constants";
import {
  formatHours,
  formatNzDate,
  formatNzDateTime,
  scheduleSummary,
  type ChildAgeInfo,
  type EnrolmentStatus,
} from "@/lib/child-format";
import type { AccidentIllnessRecord, ChildWithDetails, EmailMessage } from "@/lib/types";
import type { ChildContactsResult } from "@/lib/data/child-profile";
import type { ManagedChildContact } from "@/lib/data/contact-directory";
import type { NsnView } from "@/lib/children/nsn";

// The profile's Overview tab: a read-only summary in five panels. Every
// value comes from this child's records; anything not recorded says
// "Not recorded" (rather than being left blank or shown as "none").

function NotRecorded({ children = "Not recorded" }: { children?: React.ReactNode }) {
  return <span className="text-charcoal/70">{children}</span>;
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[8.5rem_1fr] gap-3 px-5 py-2.5 sm:grid-cols-[10rem_1fr]">
      <dt className="text-sm text-charcoal/70">{label}</dt>
      <dd className="min-w-0 break-words text-sm text-charcoal">{children}</dd>
    </div>
  );
}

function telHref(phone: string) {
  return `tel:${phone.replace(/[^\d+]/g, "")}`;
}

function ContactTags({ c, restricted = false }: { c: ManagedChildContact; restricted?: boolean }) {
  const tags = [
    c.is_primary_caregiver ? "Primary caregiver" : null,
    c.is_emergency_contact ? "Emergency contact" : null,
    restricted ? "Restricted — NOT cleared to collect" : c.can_pick_up ? "Can pick up" : null,
    c.conditional_access ? "Conditional access" : null,
  ].filter(Boolean);
  if (tags.length === 0) return null;
  return <p className="text-xs text-charcoal/70">{tags.join(" · ")}</p>;
}

/** Important things to know about this child, shown above the panels. */
export function ChildAlerts({
  child,
  contacts,
}: {
  child: ChildWithDetails;
  contacts: ChildContactsResult;
}) {
  const forbidden = contacts.ok ? contacts.child.contacts.filter((c) => c.forbidden_access) : [];
  const firstName = child.full_name.trim().split(/\s+/)[0];
  if (forbidden.length === 0) return null;
  return (
    <section
      aria-label="Important"
      className="flex flex-col gap-2 rounded-2xl border-2 border-status-action bg-status-actionBg px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex gap-3">
        <span aria-hidden="true" className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-status-action text-sm font-bold text-white">
          !
        </span>
        <div>
          <p className="font-semibold text-charcoal">
            Forbidden access — {forbidden.length === 1 ? "this person" : "these people"} must not collect {firstName}
          </p>
          <ul className="mt-1 text-sm text-charcoal">
            {forbidden.map((c) => (
              <li key={c.id}>
                <span className="font-medium">{c.full_name}</span>
                {c.relationship && <> · {c.relationship}</>}
                {c.notes && <span className="text-charcoal/80"> — {c.notes}</span>}
              </li>
            ))}
          </ul>
        </div>
      </div>
      <TabLink tab="contacts" className="self-start sm:self-center">
        View contacts
      </TabLink>
    </section>
  );
}

export function ChildOverview({
  child,
  age,
  enrolment,
  contacts,
  accidents,
  emails,
  restrictedContactIds = [],
  nsn = { access: "unavailable" },
}: {
  /** National Student Number — the full number only for enrolment managers. */
  nsn?: NsnView;
  /** Contacts with a current access restriction — never shown as able to
   * collect. */
  restrictedContactIds?: string[];
  child: ChildWithDetails;
  age: ChildAgeInfo;
  enrolment: EnrolmentStatus;
  contacts: ChildContactsResult;
  accidents: AccidentIllnessRecord[];
  emails: EmailMessage[];
}) {
  const schedule = scheduleSummary(child.enrolled_schedule);
  const roomColors = getRoomColorClasses(child.room_color);
  const contactList = contacts.ok ? contacts.child.contacts.filter((c) => !c.forbidden_access) : [];
  const shownContacts = contactList.slice(0, 4);
  const unsignedAccidents = accidents.filter((a) => !a.parent_signed).length;
  const latestAccident = accidents[0];

  return (
    <div className="grid grid-cols-1 items-start gap-5">
      {/* Child details */}
      <Panel
        id="panel-details"
        title="Child details"
        headerAction={<EditProfileButton variant="link">Edit</EditProfileButton>}
      >
        <dl className="divide-y divide-charcoal/10 border-t border-charcoal/10 pb-1">
          <Row label="Date of birth">{child.date_of_birth ? formatDate(child.date_of_birth) : <NotRecorded />}</Row>
          <Row label="Age">
            {age.text}
            {age.estimated && (
              <span className="mt-1 block text-xs text-charcoal/70">{age.detail}</span>
            )}
          </Row>
          <Row label="Room">
            {child.room_name ? (
              <span className="inline-flex items-center gap-2">
                <span aria-hidden="true" className={`h-2 w-2 rounded-full ${roomColors.chip}`} />
                {child.room_name}
              </span>
            ) : (
              <NotRecorded>No room</NotRecorded>
            )}
            {child.room_notes && <span className="mt-0.5 block text-xs text-charcoal/70">{child.room_notes}</span>}
          </Row>
          <Row label="Enrolment">
            <StatusPill tone={enrolment.tone}>{enrolment.label}</StatusPill>
          </Row>
          <Row label="Start date">{child.start_date ? formatDate(child.start_date) : <NotRecorded />}</Row>
          {child.leaving_date && <Row label="Leaving date">{formatDate(child.leaving_date)}</Row>}
          <Row label="Gender">{child.gender ?? <NotRecorded />}</Row>
          {nsn.access !== "unavailable" && (
            <Row label="NSN">
              <span data-nsn={nsn.access === "full" ? (nsn.nsn ? "shown" : "none") : nsn.recorded ? "hidden" : "none"}>
                {nsn.access === "full" ? (
                  nsn.nsn ? <span className="font-mono tabular-nums tracking-wide">{nsn.nsn}</span> : <NotRecorded />
                ) : nsn.recorded ? (
                  <>Recorded<span className="mt-0.5 block text-xs text-charcoal/70">Only staff who manage enrolments can see the number.</span></>
                ) : (
                  <NotRecorded />
                )}
              </span>
              <span className="mt-0.5 block text-xs text-charcoal/70">National Student Number</span>
            </Row>
          )}
          <Row label="Home address">{child.residential_address ?? <NotRecorded />}</Row>
          <Row label="Bill payer">
            {child.bill_payer_name ?? <NotRecorded>Not set</NotRecorded>}
            {child.bill_payer_unlisted_note && (
              <span className="mt-0.5 block text-xs text-charcoal/70">{child.bill_payer_unlisted_note}</span>
            )}
          </Row>
        </dl>
      </Panel>
      {/* p213: contacts, booked sessions, health and notes each have their own place now (the cards above and the
          Whānau, Bookings, Health & permissions and More tabs), so they aren't repeated here. The old note that
          allergies had nowhere to be recorded went with them: allergies live in the health record. */}
    </div>
  );
}
