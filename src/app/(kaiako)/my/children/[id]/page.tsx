/* eslint-disable @next/next/no-img-element -- short-lived signed photo address, not optimisable */
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getMyChild, getMyContext } from "@/lib/data/my";
import { Flag } from "@/components/my/child-row";
import { ALLERGY_STATUS_LABEL, INSTRUCTIONS_SOURCE_LABEL, RESTRICTION_KIND_LABEL, answerLabel, questionFor, type AllergyStatus } from "@/lib/children/records";
import { formatDate, formatTime, initials } from "@/lib/utils";

export const metadata = { title: "Child" };
export const dynamic = "force-dynamic";

function ageLabel(dob: string | null): string | null {
  if (!dob) return null;
  const [y, m, d] = dob.split("-").map(Number);
  const now = new Date(new Date().toLocaleString("en-US", { timeZone: "Pacific/Auckland" }));
  let months = (now.getFullYear() - y) * 12 + (now.getMonth() + 1 - m);
  if (now.getDate() < d) months -= 1;
  if (months < 0) return null;
  const years = Math.floor(months / 12);
  const rest = months % 12;
  if (years === 0) return `${rest} ${rest === 1 ? "month" : "months"}`;
  return rest === 0 ? `${years} ${years === 1 ? "year" : "years"}` : `${years} ${years === 1 ? "year" : "years"} ${rest} ${rest === 1 ? "month" : "months"}`;
}

function telHref(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, "")}`;
}

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="card overflow-hidden">
      <h2 id={id} className="border-b border-charcoal/10 px-4 py-2.5 text-sm font-semibold text-charcoal">
        {title}
      </h2>
      <div className="px-4 py-3">{children}</div>
    </section>
  );
}

export default async function MyChildPage({ params }: { params: { id: string } }) {
  const me = await getMyContext();
  if (!me) redirect("/login");
  if (me.state !== "ok") return null;
  const child = await getMyChild(params.id);
  if (!child) notFound();

  const age = ageLabel(child.dateOfBirth);
  const status = (child.allergyStatus ?? "not_confirmed") as AllergyStatus;
  const bookedDays = child.booked.filter((b) => b.start && b.end);
  const mayCollect = child.contacts.filter((c) => c.canPickUp && !c.forbidden);

  return (
    <div className="flex flex-col gap-4">
      <Link href="/my" className="self-start text-sm font-medium text-lilac-700 underline-offset-4 hover:underline">
        ← Back to today
      </Link>

      <div className="flex items-center gap-4">
        {child.photoUrl ? (
          <img src={child.photoUrl} alt="" className="h-20 w-20 shrink-0 rounded-full object-cover" />
        ) : (
          <span aria-hidden="true" className="flex h-20 w-20 shrink-0 items-center justify-center rounded-full bg-lilac-100 text-2xl font-semibold text-charcoal/70">
            {initials(child.name)}
          </span>
        )}
        <div className="min-w-0">
          <h1 className="break-words text-2xl font-bold tracking-tight text-charcoal">{child.name}</h1>
          <p className="mt-0.5 text-sm text-charcoal/70">{[child.roomName, age, child.dateOfBirth ? `born ${formatDate(child.dateOfBirth)}` : null].filter(Boolean).join(" · ") || "No room set"}</p>
        </div>
      </div>

      {child.restrictions.length > 0 && (
        <section aria-labelledby="restrictions-title" className="rounded-xl border border-status-action/40 bg-status-actionBg px-4 py-3">
          <h2 id="restrictions-title" className="text-sm font-semibold text-charcoal">
            Access and collection restriction
          </h2>
          <ul className="mt-2 flex flex-col gap-3">
            {child.restrictions.map((r) => (
              <li key={r.id} className="text-sm text-charcoal">
                <span className="block font-semibold">
                  {r.person} — {RESTRICTION_KIND_LABEL[r.kind]}
                </span>
                <span className="mt-0.5 block whitespace-pre-line">{r.instructions}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Section id="allergy-title" title="Allergies and medical">
        {child.allergies.length === 0 ? (
          <p className="text-sm text-charcoal">
            {status === "none_known" ? (
              ALLERGY_STATUS_LABEL.none_known
            ) : (
              <Flag tone="attention">{status === "recorded" ? "Allergies are marked as recorded but none are listed — check with your manager" : "Not yet confirmed with whānau — check with your manager"}</Flag>
            )}
          </p>
        ) : (
          <ul className="flex flex-col gap-4">
            {child.allergies.map((a) => (
              <li key={a.id} className="text-sm text-charcoal">
                <Flag tone="action">{a.allergen}</Flag>
                <dl className="mt-2 grid grid-cols-1 gap-x-4 gap-y-1.5 sm:grid-cols-[9rem_1fr]">
                  {a.known_reaction && (
                    <>
                      <dt className="text-charcoal/70">Reaction</dt>
                      <dd className="whitespace-pre-line">{a.known_reaction}</dd>
                    </>
                  )}
                  {a.instructions && (
                    <>
                      <dt className="text-charcoal/70">What to do</dt>
                      <dd className="whitespace-pre-line">
                        {a.instructions}
                        {a.instructions_source && <span className="block text-xs text-charcoal/70">{INSTRUCTIONS_SOURCE_LABEL[a.instructions_source]}</span>}
                      </dd>
                    </>
                  )}
                  {a.medication_location && (
                    <>
                      <dt className="text-charcoal/70">Medication kept</dt>
                      <dd>{a.medication_location}</dd>
                    </>
                  )}
                  {a.plan_location && (
                    <>
                      <dt className="text-charcoal/70">Care plan kept</dt>
                      <dd>{a.plan_location}</dd>
                    </>
                  )}
                </dl>
              </li>
            ))}
          </ul>
        )}
        {(child.dietary || child.ownSunblock || child.sunblockInstructions) && (
          <dl className="mt-3 grid grid-cols-1 gap-x-4 gap-y-1.5 border-t border-charcoal/10 pt-3 text-sm text-charcoal sm:grid-cols-[9rem_1fr]">
            {child.dietary && (
              <>
                <dt className="text-charcoal/70">Diet</dt>
                <dd className="whitespace-pre-line">{child.dietary}</dd>
              </>
            )}
            {(child.ownSunblock || child.sunblockInstructions) && (
              <>
                <dt className="text-charcoal/70">Sunblock</dt>
                <dd className="whitespace-pre-line">{[child.ownSunblock ? "Uses their own sunblock" : null, child.sunblockInstructions].filter(Boolean).join(". ")}</dd>
              </>
            )}
          </dl>
        )}
      </Section>

      <Section id="contacts-title" title="Who to call and who may collect">
        {child.contacts.length === 0 ? (
          <p className="text-sm text-charcoal">
            <Flag tone="attention">No contacts on file — check with your manager</Flag>
          </p>
        ) : (
          <>
            {mayCollect.length === 0 && (
              <p className="mb-3 text-sm text-charcoal">
                <Flag tone="attention">Nobody is recorded as able to collect — check with your manager before releasing this child</Flag>
              </p>
            )}
            <ul className="-my-3 divide-y divide-charcoal/10">
              {child.contacts.map((c) => (
                <li key={c.id} className="py-3 text-sm text-charcoal">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-base font-semibold">{c.name}</span>
                    {c.relationship && <span className="text-charcoal/70">{c.relationship}</span>}
                  </span>
                  <span className="mt-1.5 flex flex-wrap gap-1.5">
                    {c.forbidden ? (
                      <Flag tone="action">Must not collect or be given access</Flag>
                    ) : c.canPickUp ? (
                      <Flag tone="neutral">May collect</Flag>
                    ) : c.conditionalAccess ? null : (
                      <Flag tone="attention">Not recorded as able to collect</Flag>
                    )}
                    {c.conditionalAccess && !c.forbidden && <Flag tone="attention">Conditions apply</Flag>}
                    {c.noInformation && <Flag tone="action">Don&apos;t share information or photos</Flag>}
                    {c.isPrimaryCaregiver && <Flag tone="neutral">Primary caregiver</Flag>}
                    {c.isEmergency && <Flag tone="neutral">Emergency contact</Flag>}
                  </span>
                  {c.notes && <span className="mt-1.5 block whitespace-pre-line text-charcoal/80">{c.notes}</span>}
                  {(c.phone || c.altPhone) && (
                    <span className="mt-2 flex flex-wrap gap-2">
                      {[c.phone, c.altPhone].filter((p): p is string => Boolean(p)).map((p) => (
                        <a key={p} href={telHref(p)} className="btn-secondary min-h-[44px]">
                          Call {p}
                        </a>
                      ))}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </Section>

      <Section id="booked-title" title="Booked sessions">
        {bookedDays.length === 0 ? (
          <p className="text-sm text-charcoal/70">No booked sessions on file.</p>
        ) : (
          <dl className="grid grid-cols-[7rem_1fr] gap-x-4 gap-y-1.5 text-sm text-charcoal">
            {child.booked.map((b) => (
              <div key={b.day} className="contents">
                <dt className="text-charcoal/70">{b.day}</dt>
                <dd>{b.start && b.end ? `${formatTime(b.start)}–${formatTime(b.end)}` : "—"}</dd>
              </div>
            ))}
          </dl>
        )}
        {child.bookingNotConfirmed && <p className="mt-2 text-sm text-charcoal/70">These days are still to be confirmed with whānau.</p>}
        {child.roomNotes && <p className="mt-3 whitespace-pre-line border-t border-charcoal/10 pt-3 text-sm text-charcoal">{child.roomNotes}</p>}
      </Section>

      {child.permissions.length > 0 && (
        <Section id="permissions-title" title="Permissions from whānau">
          <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-2 text-sm text-charcoal">
            {child.permissions.map((p) => (
              <div key={p.key} className="contents">
                <dt>{questionFor(p.key) === p.key ? p.label : questionFor(p.key)}</dt>
                <dd>
                  <Flag tone={p.state === "granted" ? "neutral" : p.state === "not_recorded" ? "attention" : "action"}>{answerLabel(p.state)}</Flag>
                </dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-xs text-charcoal/70">Only &ldquo;Yes&rdquo; means yes. If it says &ldquo;Not recorded&rdquo;, treat it as no until whānau have confirmed.</p>
        </Section>
      )}
    </div>
  );
}
