"use client";

import { EMAIL_REMINDER_TEMPLATE_KEY } from "@/lib/constants";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Drawer } from "@/components/ui/drawer";
import { EmptyState } from "@/components/ui/empty-state";
import { createEmailTemplate, removeEmailTemplate, updateEmailTemplate } from "@/lib/actions/email";
import { setReminderDefault } from "@/lib/actions/email-design";
import { TEMPLATE_GROUPS, TOKEN_INFO, splitTokens, templateDescription, tokenLabel, tokensIn } from "@/lib/email-format";
import { fmtDateTime } from "@/lib/finance-format";
import type { EmailTemplate, EmailTemplateCategory } from "@/lib/types";
import { normalizeDesign } from "@/lib/email-design/model";
import { WELCOME_TEMPLATE_KEY } from "@/lib/email-design/presets";

// The Welcome to Beach Kids template is never "used" through the general
// composer: that would fill it with sample names. It is prepared for a real
// family in the personalised welcome screen, which every other way in
// (Home, + Create, a child, a family account) opens too.
const WELCOME_PREPARE = "/children/welcome";

// Two welcomes, named for what they do (Email redesign). Only the
// personalised one builds private copies from family records. The stored
// template names are unchanged.
const PERSONALISED_NOTE = "Builds a private copy for each adult from the family's own records: their children, first day, room team, and fees for the bill payer only. Prepared, checked and approved per family.";
const SHORT_NOTE = "A short welcome you write and send like any quick email. It doesn't read family records or build separate copies.";
function displayName(t: { key: string; label: string }): string {
  if (t.key === WELCOME_TEMPLATE_KEY) return "Family welcome · personalised";
  if (t.key === EMAIL_REMINDER_TEMPLATE_KEY.welcome) return "Short welcome note";
  return t.label;
}
/** An enrolment template (or the personalised welcome) that doesn't mention the Childcare Subsidy form: flagged for review, never changed. */
function needsSubsidyReview(t: { key: string; category?: string | null; subject?: string | null; body?: string | null; design?: unknown }): boolean {
  if (t.key !== WELCOME_TEMPLATE_KEY && t.category !== "enrolment") return false;
  const text = `${t.subject ?? ""} ${t.body ?? ""} ${t.design ? JSON.stringify(t.design) : ""}`;
  return !/childcare subsidy|work and income|\bwinz\b/i.test(text);
}
import { useSampleHtml } from "@/components/email/design/design-dialogs";

/** A design template, shown as families would see it (with sample names). */
function DesignTemplatePreview({ template }: { template: EmailTemplate }) {
  const design = useMemo(() => normalizeDesign(template.design), [template.design]);
  const [logo, setLogo] = useState("/brand/beach-kids-logo-email.png");
  useEffect(() => setLogo(`${window.location.origin}/brand/beach-kids-logo-email.png`), []);
  const html = useSampleHtml(design, template.subject, template.preview_text ?? "", logo);
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-charcoal/70">
        Subject: <span className="font-medium text-charcoal">{template.subject}</span>
        {template.preview_text ? <span> · {template.preview_text}</span> : null}
      </p>
      {/* This label is part of the page, never of the email. */}
      <p className="rounded-xl bg-[#f5f3ee] px-3 py-2 text-sm text-charcoal" data-sample-preview-label>
        <span className="font-semibold">Sample preview.</span> The names, rooms, dates and fees shown are made up, so you can check the design and wording.
        {template.key === WELCOME_TEMPLATE_KEY ? " To see or test what a real family would receive, choose Prepare for a family." : ""}
      </p>
      <iframe title={`${template.label} preview`} srcDoc={html} className="h-[60vh] w-full rounded-xl border border-charcoal/15" data-design-template-preview />
      {template.key !== WELCOME_TEMPLATE_KEY && <p className="text-xs text-charcoal/60">Using it starts a new draft. Changing that draft never changes this template.</p>}
    </div>
  );
}

/** "Use for birthday reminders": Home → Prepare birthday email and the
 * Email page's birthday reminders then open this design for the child. */
function BirthdayDefault({ template, current, onChanged }: { template: EmailTemplate; current: string | null; onChanged: (msg: string) => void }) {
  const [state, setState] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const on = template.reminder_default === "birthday";
  async function change(next: boolean) {
    setState({ busy: true, error: null });
    const res = await setReminderDefault(template.key, "birthday", next);
    if (!res.success) return setState({ busy: false, error: res.error });
    setState({ busy: false, error: null });
    onChanged(next ? `Birthday reminders now open "${template.label}".` : `Birthday reminders open the plain "Birthday wishes" template again.`);
  }
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-charcoal/10 bg-sand-50 p-3 text-sm" data-birthday-default-panel>
      <p className="text-charcoal">
        {on ? (
          <>
            <strong>Used for birthday reminders.</strong> Prepare birthday email opens this design with the child and their birthday filled in.
          </>
        ) : (
          <>Birthday reminders currently open {current ? <>&quot;{current}&quot;</> : "the plain Birthday wishes template"}.</>
        )}
      </p>
      <div>
        <button type="button" className="btn-secondary px-3 py-1.5" disabled={state.busy} onClick={() => void change(!on)} data-toggle-birthday-default>
          {state.busy ? "Saving…" : on ? "Stop using for birthday reminders" : "Use for birthday reminders"}
        </button>
      </div>
      {state.error && (
        <p role="alert" className="rounded-lg bg-status-actionBg px-3 py-2 text-xs text-charcoal">
          {state.error}
        </p>
      )}
    </div>
  );
}

function Highlighted({ text }: { text: string }) {
  return (
    <>
      {splitTokens(text).map((p, i) =>
        p.token ? (
          <mark key={i} className="rounded bg-lilac-100 px-1 text-charcoal" title={TOKEN_INFO[p.token]?.source}>
            {tokenLabel(p.token)}
          </mark>
        ) : (
          <span key={i}>{p.text}</span>
        )
      )}
    </>
  );
}

export const isCustomTemplate = (key: string) => key.startsWith("custom_");

/** Adds a personalisation field at the end of a message. */
function FieldPicker({ onPick }: { onPick: (token: string) => void }) {
  return (
    <select
      aria-label="Add a personalisation field"
      className="input w-auto py-1.5 text-sm"
      value=""
      onChange={(e) => {
        if (e.target.value) onPick(e.target.value);
      }}
    >
      <option value="">+ Add a field…</option>
      {Object.entries(TOKEN_INFO).map(([k, v]) => (
        <option key={k} value={k}>
          {v.label}
        </option>
      ))}
    </select>
  );
}

/** Edit a template, or make a new one (template = null). */
function TemplateEditor({ template, onDone, onCreated }: { template: EmailTemplate | null; onDone: () => void; onCreated?: (key: string) => void }) {
  const router = useRouter();
  const busy = useRef(false);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const [label, setLabel] = useState(template?.label ?? "");
  const [category, setCategory] = useState<EmailTemplateCategory>(template?.category ?? "everyday");
  const [subject, setSubject] = useState(template?.subject ?? "");
  const [body, setBody] = useState(template?.body ?? "Kia ora {{parent_name}},\n\n\n\nNgā mihi nui,\nBeach Kids");
  const [state, setState] = useState<{ saving: boolean; error: string | null }>({ saving: false, error: null });
  const unknown = tokensIn(subject, body).filter((t) => !TOKEN_INFO[t]);

  async function save() {
    if (busy.current) return;
    busy.current = true;
    setState({ saving: true, error: null });
    const res = template
      ? { ...(await updateEmailTemplate(template.key, { label, subject, body, category })), key: template.key }
      : await createEmailTemplate({ label, subject, body, category });
    busy.current = false;
    if (!res.success) {
      setState({ saving: false, error: res.error });
      return;
    }
    setState({ saving: false, error: null });
    router.refresh();
    if (template) onDone();
    else onCreated?.(res.key);
  }

  return (
    <div className="flex flex-col gap-4" data-template-editor>
      <div>
        <label htmlFor="tpl-name" className="mb-1.5 block text-sm font-medium text-charcoal">
          Name
        </label>
        <input id="tpl-name" className="input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Sunhat reminder" />
      </div>
      <div>
        <label htmlFor="tpl-group" className="mb-1.5 block text-sm font-medium text-charcoal">
          Group
        </label>
        <select id="tpl-group" className="input" value={category} onChange={(e) => setCategory(e.target.value as EmailTemplateCategory)}>
          {TEMPLATE_GROUPS.map((g) => (
            <option key={g.key} value={g.key}>
              {g.label}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="tpl-subject" className="mb-1.5 block text-sm font-medium text-charcoal">
          Subject
        </label>
        <input id="tpl-subject" className="input" value={subject} onChange={(e) => setSubject(e.target.value)} />
      </div>
      <div>
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
          <label htmlFor="tpl-body" className="block text-sm font-medium text-charcoal">
            Message
          </label>
          <FieldPicker
            onPick={(t) => {
              // Put the field where the cursor is (or at the end).
              const el = bodyRef.current;
              const at = el ? el.selectionStart : body.length;
              const end = el ? el.selectionEnd : body.length;
              const token = `{{${t}}}`;
              setBody(body.slice(0, at) + token + body.slice(end));
              requestAnimationFrame(() => {
                el?.focus();
                el?.setSelectionRange(at + token.length, at + token.length);
              });
            }}
          />
        </div>
        <textarea ref={bodyRef} id="tpl-body" className="input min-h-[16rem] leading-relaxed" value={body} onChange={(e) => setBody(e.target.value)} />
        <p className="mt-1 text-xs text-charcoal/70">
          Fields in {"{{double braces}}"} are filled in for each recipient — keep them exactly as written.{template ? " Changes apply to new emails only." : ""}
        </p>
      </div>
      {unknown.length > 0 && (
        <p role="alert" className="rounded-xl border border-status-attention/40 bg-status-attentionBg px-3 py-2 text-sm text-charcoal">
          {unknown.map((u) => `{{${u}}}`).join(", ")} isn&apos;t a field Earlydesk can fill in, so it would need replacing every time.
        </p>
      )}
      {state.error && (
        <p role="alert" className="rounded-xl border border-status-action/40 bg-status-actionBg px-3 py-2 text-sm text-charcoal">
          {state.error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-secondary" disabled={state.saving} onClick={onDone}>
          Cancel
        </button>
        <button type="button" className="btn-primary" disabled={state.saving} onClick={save} data-save-template>
          {state.saving ? "Saving…" : template ? "Save template" : "Create template"}
        </button>
      </div>
    </div>
  );
}

/** Templates grouped by purpose, with a preview of each and a way to start
 * an email from it. */
export function TemplateLibrary({ templates, childId }: { templates: EmailTemplate[]; childId?: string }) {
  const [query, setQuery] = useState("");
  const router = useRouter();
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [removing, setRemoving] = useState<{ busy: boolean; error: string | null } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const q = query.trim().toLowerCase();
  const visible = useMemo(
    () =>
      templates.filter(
        (t) => !q || t.label.toLowerCase().includes(q) || t.subject.toLowerCase().includes(q) || templateDescription(t.key, t.body).toLowerCase().includes(q)
      ),
    [templates, q]
  );
  const open = templates.find((t) => t.key === openKey) ?? null;
  const close = useCallback(() => {
    setOpenKey(null);
    setEditing(false);
    setCreating(false);
    setRemoving(null);
  }, []);
  async function remove(key: string, label: string) {
    setRemoving({ busy: true, error: null });
    const res = await removeEmailTemplate(key);
    if (!res.success) return setRemoving({ busy: false, error: res.error });
    setNotice(`Removed "${label}". Emails already written from it aren't affected.`);
    close();
    router.refresh();
  }
  const composeHref = (key: string) =>
    templates.find((t) => t.key === key)?.design ? `/email/design?template=${encodeURIComponent(key)}` : `/email/compose?template=${key}${childId ? `&childId=${childId}` : ""}`;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="w-full max-w-sm">
          <label htmlFor="template-search" className="sr-only">
            Search templates
          </label>
          <input id="template-search" type="search" className="input" placeholder="Search templates" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <button
          type="button"
          className="btn-primary"
          onClick={() => {
            setOpenKey(null);
            setNotice(null);
            setCreating(true);
          }}
          data-new-template
        >
          New template
        </button>
      </div>
      {notice && (
        <p role="status" className="rounded-xl border border-status-ready/30 bg-status-readyBg px-4 py-3 text-sm text-charcoal" data-template-notice>
          {notice}
        </p>
      )}

      {visible.length === 0 && <EmptyState title="No templates match" description="Try another word, or start a blank email." />}

      {TEMPLATE_GROUPS.map((g) => {
        const items = visible.filter((t) => t.category === g.key);
        if (items.length === 0) return null;
        return (
          <section key={g.key} aria-labelledby={`grp-${g.key}`} className="flex flex-col gap-3">
            <div>
              <h2 id={`grp-${g.key}`} className="text-base font-semibold text-charcoal">
                {g.label}
              </h2>
              <p className="text-sm text-charcoal/70">{g.description}</p>
            </div>
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {items.map((t) => {
                const fields = tokensIn(t.subject, t.body);
                return (
                  <li key={t.key} className="flex flex-col gap-2 rounded-2xl border border-charcoal/10 bg-white p-4">
                    <h3 className="flex flex-wrap items-center gap-2 text-sm font-semibold text-charcoal" data-template-card={t.label}>
                      {displayName(t)}
                      {Boolean(t.design) && <span className="rounded-md bg-sand-200 px-1.5 py-0.5 text-[11px] font-medium text-charcoal">Design</span>}
                      {isCustomTemplate(t.key) && <span className="rounded-md bg-lilac-100 px-1.5 py-0.5 text-[11px] font-medium text-lilac-700">Your template</span>}
                      {t.reminder_default === "birthday" && <span className="rounded-md bg-status-readyBg px-1.5 py-0.5 text-[11px] font-medium text-status-ready" data-birthday-default>Birthday reminders</span>}
                    </h3>
                    <p className="text-sm text-charcoal/70">{t.key === WELCOME_TEMPLATE_KEY ? PERSONALISED_NOTE : t.key === EMAIL_REMINDER_TEMPLATE_KEY.welcome ? SHORT_NOTE : t.design ? t.preview_text || "A designed email with photos and sections." : templateDescription(t.key, t.body)}</p>
                    {needsSubsidyReview(t) && (
                      <p className="rounded-lg bg-status-attentionBg/60 px-2.5 py-1.5 text-xs text-charcoal" data-subsidy-review>
                        No Work and Income Childcare Subsidy reminder in this template. Check whether it needs one; nothing is added automatically.
                      </p>
                    )}
                    {fields.length > 0 && (
                      <p className="text-xs text-charcoal/70">
                        Fills in: {fields.map(tokenLabel).join(", ").toLowerCase()}
                        {fields.some((f) => TOKEN_INFO[f]?.manual) && " (some typed in when composing)"}
                      </p>
                    )}
                    {t.key === WELCOME_TEMPLATE_KEY ? (
                      <div className="mt-auto flex flex-wrap gap-2 pt-1" data-welcome-template-options>
                        <Link href={`/email/design?editTemplate=${encodeURIComponent(t.key)}`} className="btn-secondary px-3 py-1.5" data-welcome-template-edit>
                          Edit template
                        </Link>
                        <button type="button" className="btn-secondary px-3 py-1.5" onClick={() => setOpenKey(t.key)} data-welcome-template-sample>
                          Preview sample
                        </button>
                        <Link href={WELCOME_PREPARE} className="btn-primary px-3 py-1.5" data-welcome-template-prepare>
                          Prepare for a family
                        </Link>
                      </div>
                    ) : (
                      <div className="mt-auto flex flex-wrap gap-2 pt-1">
                        <button type="button" className="btn-secondary px-3 py-1.5" onClick={() => setOpenKey(t.key)}>
                          Preview<span className="sr-only"> {t.label}</span>
                        </button>
                        <Link href={composeHref(t.key)} className="btn-primary px-3 py-1.5">
                          Use template<span className="sr-only"> {t.label}</span>
                        </Link>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}

      <Drawer open={creating} onRequestClose={close} title="New template" description="Write it once, then use it whenever you start an email.">
        {creating && (
          <TemplateEditor
            template={null}
            onDone={close}
            onCreated={(key) => {
              setCreating(false);
              setNotice("Template created. It's now in this list and in Compose under “Start from”.");
              setOpenKey(key);
            }}
          />
        )}
      </Drawer>

      <Drawer
        open={open !== null}
        onRequestClose={close}
        title={open ? (editing ? `Edit ${open.label}` : open.label) : "Template"}
        description={open ? `${TEMPLATE_GROUPS.find((g) => g.key === open.category)?.label ?? ""} · updated ${fmtDateTime(open.updated_at)}` : undefined}
        footer={
          open && !editing ? (
            <div className="flex flex-wrap justify-between gap-2">
              <div className="flex flex-wrap gap-2">
                {!open.design && (
                  <button type="button" className="btn-secondary" onClick={() => setEditing(true)}>
                    Edit template
                  </button>
                )}
                {Boolean(open.design) && (
                  <Link href={`/email/design?editTemplate=${encodeURIComponent(open.key)}`} className="btn-secondary" data-edit-design-template>
                    {open.key === WELCOME_TEMPLATE_KEY ? "Edit template" : "Edit design"}
                  </Link>
                )}
                {isCustomTemplate(open.key) &&
                  (removing && !removing.error ? (
                    <span className="flex items-center gap-2 text-sm text-charcoal">
                      Remove this template?
                      <button type="button" className="btn-danger px-3 py-1.5" disabled={removing.busy} onClick={() => void remove(open.key, open.label)} data-confirm-remove>
                        {removing.busy ? "Removing…" : "Remove"}
                      </button>
                      <button type="button" className="btn-ghost px-3 py-1.5" onClick={() => setRemoving(null)}>
                        Keep
                      </button>
                    </span>
                  ) : (
                    <button type="button" className="btn-ghost text-status-action hover:bg-status-actionBg" onClick={() => setRemoving({ busy: false, error: null })} data-remove-template>
                      Remove
                    </button>
                  ))}
              </div>
              {open.key === WELCOME_TEMPLATE_KEY ? (
                <Link href={WELCOME_PREPARE} className="btn-primary" data-welcome-template-prepare-drawer>
                  Prepare for a family
                </Link>
              ) : (
                <Link href={composeHref(open.key)} className="btn-primary">
                  Use template
                </Link>
              )}
            </div>
          ) : undefined
        }
      >
        {open &&
          (open.design ? (
            <div className="flex flex-col gap-4">
              <BirthdayDefault
                template={open}
                current={templates.find((t) => t.reminder_default === "birthday")?.label ?? null}
                onChanged={(msg) => {
                  setNotice(msg);
                  router.refresh();
                }}
              />
              <DesignTemplatePreview template={open} />
            </div>
          ) : editing ? (
            <TemplateEditor key={open.key} template={open} onDone={() => setEditing(false)} />
          ) : (
            <div className="flex flex-col gap-4">
              {removing?.error && (
                <p role="alert" className="rounded-xl border border-status-action/40 bg-status-actionBg px-3 py-2 text-sm text-charcoal">
                  {removing.error}
                </p>
              )}
              <p className="text-sm text-charcoal/70">Highlighted words are filled in for each recipient.</p>
              <article className="rounded-xl border border-charcoal/15 bg-canvas p-4">
                <p className="text-base font-semibold text-charcoal">
                  <Highlighted text={open.subject} />
                </p>
                <div className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-charcoal">
                  <Highlighted text={open.body} />
                </div>
              </article>
              {tokensIn(open.subject, open.body).length > 0 && (
                <dl className="grid grid-cols-[10rem_1fr] gap-x-3 gap-y-1.5 text-sm">
                  {tokensIn(open.subject, open.body).map((t) => (
                    <div key={t} className="contents">
                      <dt className="text-charcoal">{tokenLabel(t)}</dt>
                      <dd className="text-charcoal/70">{TOKEN_INFO[t]?.source ?? "Not a known field"}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </div>
          ))}
      </Drawer>
    </div>
  );
}
