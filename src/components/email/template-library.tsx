"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Drawer } from "@/components/ui/drawer";
import { FamilyBoostEmailPreview } from "@/components/finances/familyboost-preview";
import { createEmailTemplate, removeEmailTemplate, updateEmailTemplate } from "@/lib/actions/email";
import { setReminderDefault } from "@/lib/actions/email-design";
import { TEMPLATE_GROUPS, TOKEN_INFO, splitTokens, tokenLabel, tokensIn } from "@/lib/email-format";
import { LinkMenu, type MenuLink } from "@/components/staff/directory/menu";
import type { CatalogueEntry } from "@/lib/data/template-catalogue";
import { fmtDateTime } from "@/lib/finance-format";
import type { EmailTemplate, EmailTemplateCategory } from "@/lib/types";
import { normalizeDesign } from "@/lib/email-design/model";
import { WELCOME_TEMPLATE_KEY } from "@/lib/email-design/presets";

// The Welcome to Beach Kids template is never "used" through the general
// composer: that would fill it with sample names. It is prepared for a real
// family in the personalised welcome screen, which every other way in
// (Home, + Create, a child, a family account) opens too.
const WELCOME_PREPARE = "/children/welcome";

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
        {template.key === WELCOME_TEMPLATE_KEY ? " To see or test what a real family would receive, choose a family." : ""}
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

const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** The artwork tile: the design's own banner, or a quiet branded tile. Never anyone's details. */
function Art({ art }: { art: CatalogueEntry["art"] }) {
  if (art) {
    return <span aria-hidden="true" className="h-14 w-20 shrink-0 rounded-xl bg-cover bg-center" style={{ backgroundImage: `url(${art.src})`, backgroundPosition: art.position ?? "center" }} data-template-art="design" />;
  }
  return (
    <span aria-hidden="true" className="flex h-14 w-20 shrink-0 items-center justify-center rounded-xl bg-lilac-50 ring-1 ring-inset ring-lilac-100" data-template-art="fallback">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/brand/beach-kids-logo-email.png" alt="" className="h-7 w-auto opacity-80" />
    </span>
  );
}

/** One template: artwork, name, one line, and its one way in. Other permitted actions in ⋯. */
function TemplateRow({ entry, onPreview, onEditText, onFamilyBoost }: { entry: CatalogueEntry; onPreview: (key: string) => void; onEditText: (key: string) => void; onFamilyBoost: () => void }) {
  const menu: MenuLink[] = entry.menu.map((m) => ({
    key: m.key,
    label: m.label,
    href: m.href ?? m.edit,
    onSelect: m.familyboost ? onFamilyBoost : m.preview ? () => onPreview(m.preview!) : m.editText ? () => onEditText(m.editText!) : undefined,
  }));
  return (
    <li className="flex flex-wrap items-center gap-3 rounded-2xl border border-charcoal/10 bg-white p-4 transition-colors hover:border-lilac-400 sm:flex-nowrap" data-template-row={entry.id}>
      <Art art={entry.art} />
      <span className="min-w-[10rem] flex-1">
        <span className="block font-medium text-charcoal" data-template-card={entry.title}>
          {entry.title}
        </span>
        <span className="block text-sm text-charcoal/70">{entry.blurb}</span>
      </span>
      <span className="flex w-full items-center justify-end gap-1 sm:w-auto sm:shrink-0">
        <Link
          href={entry.action.href}
          className="inline-flex min-h-[44px] items-center rounded-lg px-2 text-sm font-medium text-lilac-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-700"
          data-template-action={entry.id}
        >
          {entry.action.label} <span aria-hidden="true">&nbsp;→</span>
          <span className="sr-only">: {entry.title}</span>
        </Link>
        {menu.length > 0 && (
          <LinkMenu
            title={entry.title}
            items={menu}
            trigger={<span aria-hidden="true" className="text-lg leading-none">⋯</span>}
            buttonLabel={`More for ${entry.title}`}
            buttonClassName="inline-flex h-11 w-11 items-center justify-center rounded-lg text-charcoal/70 hover:bg-charcoal/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-700"
            dataAttr={{ "data-template-more": entry.id }}
          />
        )}
      </span>
    </li>
  );
}

/** Email → Templates: one searchable list of the centre's designed emails
 * and workflows, each row opening the right chooser or a new copy. */
export function TemplateLibrary({ entries, templates }: { entries: CatalogueEntry[]; templates: EmailTemplate[] }) {
  const [query, setQuery] = useState("");
  const router = useRouter();
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [removing, setRemoving] = useState<{ busy: boolean; error: string | null } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [familyBoost, setFamilyBoost] = useState(false);
  const q = fold(query.trim());
  const visible = useMemo(() => (q ? entries.filter((e) => fold([e.title, e.blurb, ...e.aliases].join(" ")).includes(q)) : entries), [entries, q]);
  const open = templates.find((t) => t.key === openKey) ?? null;
  const openEntry = open ? entries.find((e) => e.templateKey === open.key) ?? null : null;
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
  const fields = open ? tokensIn(open.subject, open.body) : [];

  return (
    <div className="flex flex-col gap-4" data-template-library>
      {familyBoost && <FamilyBoostEmailPreview onClose={() => setFamilyBoost(false)} />}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="w-full sm:max-w-sm">
          <label htmlFor="template-search" className="sr-only">
            Search templates
          </label>
          <input id="template-search" type="search" className="input min-h-[44px] md:min-h-0" placeholder="Search templates" value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" data-template-search />
        </div>
        <button
          type="button"
          className="btn-primary min-h-[44px] md:min-h-0"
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
        <p role="status" className="rounded-xl bg-status-readyBg px-4 py-3 text-sm text-charcoal" data-template-notice>
          {notice}
        </p>
      )}
      <h2 className="text-base font-semibold text-charcoal">Ready-made starting points</h2>
      {visible.length === 0 ? (
        <div className="rounded-2xl border border-charcoal/10 bg-white p-6 text-sm text-charcoal" data-template-empty>
          <p>No templates match &ldquo;{query.trim()}&rdquo;.</p>
          <button type="button" className="mt-2 font-medium text-lilac-700 underline" onClick={() => setQuery("")}>
            Show all templates
          </button>
        </div>
      ) : (
        <ul className="flex flex-col gap-3" aria-label="Templates" data-template-list>
          {visible.map((e) => (
            <TemplateRow
              key={e.id}
              entry={e}
              onFamilyBoost={() => setFamilyBoost(true)}
              onPreview={(key) => {
                setNotice(null);
                setEditing(false);
                setOpenKey(key);
              }}
              onEditText={(key) => {
                setNotice(null);
                setOpenKey(key);
                setEditing(true);
              }}
            />
          ))}
        </ul>
      )}
      <Drawer open={creating} onRequestClose={close} title="New template" description="Write it once, then use it whenever you start an email.">
        {creating && (
          <TemplateEditor
            template={null}
            onDone={close}
            onCreated={(key) => {
              setCreating(false);
              setNotice("Template created. It's in this list now.");
              setOpenKey(key);
            }}
          />
        )}
      </Drawer>
      <Drawer
        open={open !== null}
        onRequestClose={close}
        title={open ? (editing ? `Edit ${openEntry?.title ?? open.label}` : openEntry?.title ?? open.label) : "Template"}
        description={open ? `Shared template · updated ${fmtDateTime(open.updated_at)}` : undefined}
        footer={
          open && !editing ? (
            <div className="flex flex-wrap justify-between gap-2">
              <div className="flex flex-wrap gap-2">
                {!open.design && (
                  <button type="button" className="btn-secondary" onClick={() => setEditing(true)} data-edit-text-template>
                    Edit shared template
                  </button>
                )}
                {Boolean(open.design) && (
                  <Link href={`/email/design?editTemplate=${encodeURIComponent(open.key)}`} className="btn-secondary" data-edit-design-template>
                    Edit shared template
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
              {openEntry && (
                <Link href={openEntry.action.href} className="btn-primary" data-drawer-primary>
                  {openEntry.action.label}
                </Link>
              )}
            </div>
          ) : undefined
        }
      >
        {open && (
          <div className="flex flex-col gap-4">
            {needsSubsidyReview(open) && (
              <p className="rounded-xl bg-status-attentionBg/60 px-3 py-2 text-sm text-charcoal" data-subsidy-review>
                No Work and Income Childcare Subsidy reminder in this template. Check whether it needs one; nothing is added automatically.
              </p>
            )}
            {open.design ? (
              <>
                {open.key !== WELCOME_TEMPLATE_KEY && (
                  <BirthdayDefault
                    template={open}
                    current={templates.find((t) => t.reminder_default === "birthday")?.label ?? null}
                    onChanged={(msg) => {
                      setNotice(msg);
                      router.refresh();
                    }}
                  />
                )}
                <DesignTemplatePreview template={open} />
              </>
            ) : editing ? (
              <TemplateEditor key={open.key} template={open} onDone={() => setEditing(false)} />
            ) : (
              <>
                {removing?.error && (
                  <p role="alert" className="rounded-xl border border-status-action/40 bg-status-actionBg px-3 py-2 text-sm text-charcoal">
                    {removing.error}
                  </p>
                )}
                <p className="text-sm text-charcoal/70">Highlighted words are filled in for each recipient. Using it starts a new copy; this template doesn&apos;t change.</p>
                <article className="rounded-xl border border-charcoal/15 bg-canvas p-4">
                  <p className="text-base font-semibold text-charcoal">
                    <Highlighted text={open.subject} />
                  </p>
                  <div className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-charcoal">
                    <Highlighted text={open.body} />
                  </div>
                </article>
              </>
            )}
            {!editing && fields.length > 0 && (
              <div data-template-fields>
                <p className="text-sm font-medium text-charcoal">Filled in for each recipient</p>
                <dl className="mt-1 grid grid-cols-[10rem_1fr] gap-x-3 gap-y-1.5 text-sm">
                  {fields.map((t) => (
                    <div key={t} className="contents">
                      <dt className="text-charcoal">{tokenLabel(t)}</dt>
                      <dd className="text-charcoal/70">{TOKEN_INFO[t]?.source ?? "Not a known field"}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}
          </div>
        )}
      </Drawer>
    </div>
  );
}
