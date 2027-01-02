"use client";

import { useCallback, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Drawer } from "@/components/ui/drawer";
import { Modal } from "@/components/ui/modal";
import { deleteSelectedDrafts, sendSelectedDrafts } from "@/lib/actions/email-compose";
import { StatusPill } from "@/components/ui/status-pill";
import { EmptyState } from "@/components/ui/empty-state";
import { messageStatus, fileSize } from "@/lib/email-format";
import { fmtDateTime } from "@/lib/finance-format";
import type { MessageRow } from "@/lib/data/email-hub";

type Filters = { q: string; status: string; kind: string; days: string };

function setUrlParam(key: string, value: string | null) {
  const url = new URL(window.location.href);
  if (value) url.searchParams.set(key, value);
  else url.searchParams.delete(key);
  window.history.replaceState(window.history.state, "", url.toString());
}

export function MessageDetail({ m }: { m: MessageRow }) {
  const s = messageStatus(m);
  const links = [
    m.childId && m.childName ? { href: `/children/${m.childId}`, label: m.childName, kind: "Child" } : null,
    m.billPayerId && m.familyName ? { href: `/finances/clients/${m.billPayerId}`, label: m.familyName, kind: "Family account" } : null,
    m.staffId && m.staffName ? { href: `/staff/${m.staffId}`, label: m.staffName, kind: "Staff" } : null,
    m.enquiryId && m.enquiryName ? { href: `/email/enquiries?open=${m.enquiryId}`, label: m.enquiryName, kind: "Enquiry" } : null,
  ].filter(Boolean) as Array<{ href: string; label: string; kind: string }>;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2">
        <StatusPill tone={s.tone}>{s.label}</StatusPill>
        <span className="text-sm text-charcoal/70">{s.detail}</span>
      </div>
      {m.error && (
        <p role="alert" className="rounded-xl border border-status-action/40 bg-status-actionBg px-3 py-2 text-sm text-charcoal">
          {m.error}
        </p>
      )}
      <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-2 text-sm">
        <dt className="text-charcoal/70">To</dt>
        <dd className="break-words text-charcoal">
          {m.recipientName ? `${m.recipientName} <${m.recipientEmail}>` : m.recipientEmail}
        </dd>
        <dt className="text-charcoal/70">Created</dt>
        <dd className="text-charcoal">{fmtDateTime(m.createdAt)}</dd>
        {m.sentAt && (
          <>
            <dt className="text-charcoal/70">Sent</dt>
            <dd className="text-charcoal">{fmtDateTime(m.sentAt)}</dd>
          </>
        )}
        {m.providerId && (
          <>
            <dt className="text-charcoal/70">Service reference</dt>
            <dd className="break-all font-mono text-xs text-charcoal">{m.providerId}</dd>
          </>
        )}
        {m.templateLabel && (
          <>
            <dt className="text-charcoal/70">Template</dt>
            <dd className="text-charcoal">{m.templateLabel}</dd>
          </>
        )}
        {links.map((l) => (
          <div key={l.href} className="contents">
            <dt className="text-charcoal/70">{l.kind}</dt>
            <dd>
              <Link href={l.href} className="font-medium text-lilac-700 underline-offset-4 hover:underline">
                {l.label}
              </Link>
            </dd>
          </div>
        ))}
        <dt className="text-charcoal/70">Attachments</dt>
        <dd className="text-charcoal">{m.attachments.length ? m.attachments.map((a) => `${a.name} (${fileSize(a.size)})`).join(", ") : "None"}</dd>
      </dl>
      <article className="rounded-xl border border-charcoal/15 bg-canvas p-4" aria-label="Message">
        <p className="text-base font-semibold text-charcoal">{m.subject}</p>
        <div className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-charcoal">{m.body}</div>
      </article>
    </div>
  );
}

/** Email history with search and filters. Opening a message shows its
 * content and sending details. */
export function HistoryList({ messages, filters, initialOpen }: { messages: MessageRow[]; filters: Filters; initialOpen: string | null }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [q, setQ] = useState(filters.q);
  const [openId, setOpenId] = useState<string | null>(initialOpen);
  const open = messages.find((m) => m.id === openId) ?? null;

  // Tick boxes for unsent emails (drafts and ones that didn't send).
  // A welcome copy is tried again from the welcome itself, never ticked, edited or resent here.
  const unsent = messages.filter((m) => (m.status === "draft" || m.status === "failed") && !m.welcomeId && m.templateKey !== "staff_update");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState<"delete" | "send" | null>(null);
  const [busy, setBusy] = useState<{ label: string } | null>(null);
  const [notice, setNotice] = useState<{ tone: "ready" | "action"; text: string; details?: string[] } | null>(null);
  const chosen = unsent.filter((m) => selected.has(m.id));
  const allTicked = unsent.length > 0 && chosen.length === unsent.length;
  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const toggleAll = () => setSelected(allTicked ? new Set() : new Set(unsent.map((m) => m.id)));

  async function runDelete() {
    const ids = chosen.map((m) => m.id);
    setConfirm(null);
    setBusy({ label: `Deleting ${ids.length}…` });
    setNotice(null);
    try {
      const res = await deleteSelectedDrafts(ids);
      if (!res.success) setNotice({ tone: "action", text: res.error });
      else
        setNotice({
          tone: "ready",
          text: `Deleted ${res.deleted} draft${res.deleted === 1 ? "" : "s"}.${res.skipped ? ` ${res.skipped} couldn't be deleted because ${res.skipped === 1 ? "it was" : "they were"} already sent or being sent.` : ""}`,
        });
      setSelected(new Set());
      router.refresh();
    } catch {
      setNotice({ tone: "action", text: "Couldn't finish deleting. Check the list: anything still showing wasn't deleted." });
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  async function runSend() {
    const list = chosen;
    setConfirm(null);
    setNotice(null);
    const sent: string[] = [];
    const failed: Array<{ id: string; email: string; error: string }> = [];
    try {
      for (let i = 0; i < list.length; i += 5) {
        setBusy({ label: `Sending ${Math.min(i + 5, list.length)} of ${list.length}…` });
        const res = await sendSelectedDrafts(list.slice(i, i + 5).map((m) => m.id));
        if (!res.success) {
          failed.push(...list.slice(i).map((m) => ({ id: m.id, email: m.recipientEmail, error: res.error })));
          break;
        }
        sent.push(...res.sent);
        failed.push(...res.failed);
      }
    } catch {
      failed.push({ id: "", email: "", error: "Lost connection part-way. Check the list: anything still marked Draft wasn't sent." });
    } finally {
      setBusy(null);
    }
    setNotice({
      tone: failed.length ? "action" : "ready",
      text: `Sent ${sent.length} email${sent.length === 1 ? "" : "s"}.${failed.length ? ` ${failed.length} not sent.` : ""}`,
      details: failed.map((f) => `${f.email || "An email"}: ${f.error}`),
    });
    setSelected(new Set(failed.map((f) => f.id).filter(Boolean)));
    router.refresh();
  }

  const apply = (next: Partial<Filters>) => {
    const f = { ...filters, q, ...next };
    const qs = new URLSearchParams();
    Object.entries(f).forEach(([k, v]) => v && qs.set(k, v));
    startTransition(() => router.push(`/email/history${qs.toString() ? `?${qs}` : ""}`, { scroll: false }));
  };
  const close = useCallback(() => {
    setOpenId(null);
    setUrlParam("open", null);
  }, []);

  return (
    <section aria-label="Email history" className="flex flex-col rounded-2xl border border-charcoal/10 bg-white">
      <form
        className="flex flex-wrap items-end gap-3 border-b border-charcoal/10 px-4 py-3 sm:px-5"
        onSubmit={(e) => {
          e.preventDefault();
          apply({});
        }}
      >
        <div className="min-w-[12rem] flex-1">
          <label htmlFor="history-q" className="mb-1.5 block text-sm font-medium text-charcoal">
            Search
          </label>
          <input id="history-q" type="search" className="input" placeholder="Recipient, email address or subject" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div>
          <label htmlFor="history-status" className="mb-1.5 block text-sm font-medium text-charcoal">
            Status
          </label>
          <select id="history-status" className="input" value={filters.status} onChange={(e) => apply({ status: e.target.value })}>
            <option value="">Any status</option>
            <option value="sent">Sent</option>
            <option value="failed">Not sent</option>
            <option value="draft">Draft</option>
            <option value="sending">Sending</option>
          </select>
        </div>
        <div>
          <label htmlFor="history-kind" className="mb-1.5 block text-sm font-medium text-charcoal">
            To
          </label>
          <select id="history-kind" className="input" value={filters.kind} onChange={(e) => apply({ kind: e.target.value })}>
            <option value="">Anyone</option>
            <option value="family">Families</option>
            <option value="enquiry">Enquiries</option>
            <option value="staff">Staff</option>
            <option value="statement">Statements</option>
          </select>
        </div>
        <div>
          <label htmlFor="history-days" className="mb-1.5 block text-sm font-medium text-charcoal">
            When
          </label>
          <select id="history-days" className="input" value={filters.days} onChange={(e) => apply({ days: e.target.value })}>
            <option value="">Any time</option>
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
            <option value="90">Last 90 days</option>
          </select>
        </div>
        <button type="submit" className="btn-secondary">
          Search
        </button>
      </form>

      {messages.length === 0 ? (
        <EmptyState title="No emails match" description={Object.values(filters).some(Boolean) ? "Try another search or filter." : "Emails you draft or send will appear here."} />
      ) : (
        <div className={pending ? "opacity-60" : undefined}>
          {notice && (
            <div role={notice.tone === "action" ? "alert" : "status"} className={`border-b border-charcoal/10 px-5 py-3 text-sm text-charcoal ${notice.tone === "action" ? "bg-status-actionBg" : "bg-status-readyBg"}`} data-bulk-notice>
              <p className="font-medium">{notice.text}</p>
              {notice.details && notice.details.length > 0 && (
                <ul className="mt-1 list-disc pl-5 text-charcoal/80">
                  {notice.details.map((d, i) => (
                    <li key={i}>{d}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {unsent.length > 0 && (
            <div className="sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b border-charcoal/10 bg-white px-5 py-2.5" data-bulk-bar>
              <label className="flex min-h-[40px] cursor-pointer items-center gap-2 text-sm text-charcoal">
                <input type="checkbox" className="h-5 w-5 accent-charcoal" checked={allTicked} onChange={toggleAll} aria-label="Tick all unsent emails" data-tick-all />
                {chosen.length ? `${chosen.length} ticked` : `Tick all ${unsent.length} unsent`}
              </label>
              {busy ? (
                <span role="status" className="text-sm font-medium text-charcoal">
                  {busy.label}
                </span>
              ) : (
                chosen.length > 0 && (
                  <div className="ml-auto flex flex-wrap gap-2">
                    <button type="button" className="btn-ghost text-status-action hover:bg-status-actionBg" onClick={() => setConfirm("delete")} data-bulk-delete>
                      Delete {chosen.length}
                    </button>
                    <button type="button" className="btn-primary" onClick={() => setConfirm("send")} data-bulk-send>
                      Send {chosen.length}
                    </button>
                  </div>
                )
              )}
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="border-b border-charcoal/10 text-left text-xs font-medium text-charcoal/70">
                  {unsent.length > 0 && (
                    <th scope="col" className="w-10 py-2.5 pl-5">
                      <span className="sr-only">Tick</span>
                    </th>
                  )}
                  <th scope="col" className="px-5 py-2.5">Recipient</th>
                  <th scope="col" className="px-3 py-2.5">Subject</th>
                  <th scope="col" className="px-3 py-2.5">Date</th>
                  <th scope="col" className="px-3 py-2.5 pr-5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-charcoal/10">
                {messages.map((m) => (
                  <tr key={m.id} className={m.id === openId || selected.has(m.id) ? "bg-lilac-50" : "hover:bg-lilac-50"} data-row-status={m.status}>
                    {unsent.length > 0 && (
                      <td className="w-10 py-2.5 pl-5 align-top">
                        {(m.status === "draft" || m.status === "failed") && !m.welcomeId && m.templateKey !== "staff_update" && (
                          <input
                            type="checkbox"
                            className="mt-0.5 h-5 w-5 accent-charcoal"
                            checked={selected.has(m.id)}
                            onChange={() => toggle(m.id)}
                            disabled={Boolean(busy)}
                            aria-label={`Tick ${m.subject || "email"} to ${m.recipientName ?? m.recipientEmail}`}
                            data-tick={m.id}
                          />
                        )}
                      </td>
                    )}
                    <td className="px-5 py-2.5">
                      <span className="block text-charcoal">{m.recipientName ?? m.recipientEmail}</span>
                      <span className="block break-all text-xs text-charcoal/70">{m.recipientEmail}</span>
                    </td>
                    <td className="px-3 py-2.5">
                      <button
                        type="button"
                        className="text-left font-medium text-lilac-700 underline-offset-4 hover:underline"
                        onClick={() => {
                          setOpenId(m.id);
                          setUrlParam("open", m.id);
                        }}
                      >
                        {m.subject || "(no subject)"}
                      </button>
                      {(m.childName || m.familyName || m.staffName || m.templateLabel) && (
                        <span className="block text-xs text-charcoal/70">
                          {[m.childName ?? m.familyName ?? m.staffName, m.templateLabel].filter(Boolean).join(" · ")}
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-charcoal">{fmtDateTime(m.sentAt ?? m.createdAt)}</td>
                    <td className="px-3 py-2.5 pr-5">
                      <StatusPill tone={messageStatus(m).tone}>{messageStatus(m).label}</StatusPill>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="border-t border-charcoal/10 px-5 py-3 text-sm text-charcoal/70">
            {messages.length === 300 ? "Showing the newest 300 — narrow the search to see older emails." : `${messages.length} email${messages.length === 1 ? "" : "s"}`}
          </p>
        </div>
      )}

      <Modal open={confirm === "delete"} onClose={() => setConfirm(null)} title={`Delete ${chosen.length} unsent email${chosen.length === 1 ? "" : "s"}?`}>
        <div className="flex flex-col gap-4 text-sm text-charcoal" data-confirm-delete>
          <p>These drafts and any attachments only they use will be deleted. This can&apos;t be undone. Nothing is sent.</p>
          <ul className="max-h-48 overflow-y-auto rounded-lg border border-charcoal/10 px-3 py-2 text-charcoal/80">
            {chosen.map((m) => (
              <li key={m.id} className="truncate">
                {m.subject || "(no subject)"} · {m.recipientName ?? m.recipientEmail}
              </li>
            ))}
          </ul>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={() => setConfirm(null)}>
              Cancel
            </button>
            <button type="button" className="btn-danger" onClick={() => void runDelete()}>
              Delete {chosen.length}
            </button>
          </div>
        </div>
      </Modal>

      <Modal open={confirm === "send"} onClose={() => setConfirm(null)} title={`Send ${chosen.length} email${chosen.length === 1 ? "" : "s"}?`}>
        <div className="flex flex-col gap-4 text-sm text-charcoal" data-confirm-send>
          <p>
            Each person gets their own personalised email, exactly as saved. Any still missing a detail won&apos;t be sent. Sent emails can&apos;t be recalled.
          </p>
          <ul className="max-h-48 overflow-y-auto rounded-lg border border-charcoal/10 px-3 py-2 text-charcoal/80">
            {chosen.map((m) => (
              <li key={m.id} className="truncate">
                {m.recipientName ? `${m.recipientName} <${m.recipientEmail}>` : m.recipientEmail} · {m.subject || "(no subject)"}
              </li>
            ))}
          </ul>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={() => setConfirm(null)}>
              Cancel
            </button>
            <button type="button" autoFocus className="btn-primary" onClick={() => void runSend()}>
              Send {chosen.length}
            </button>
          </div>
        </div>
      </Modal>

      <Drawer
        open={open !== null}
        onRequestClose={close}
        title={open ? open.subject || "(no subject)" : "Email"}
        description={open ? `To ${open.recipientName ?? open.recipientEmail}` : undefined}
        footer={
          open && open.welcomeId ? (
            <div className="flex flex-wrap items-center justify-end gap-3">
              {open.status === "failed" && <span className="text-sm text-charcoal/70">{open.templateKey === "settling_update_design" ? "An updated visits copy is tried again from that email, where it\u2019s checked first." : "A welcome copy is tried again from the welcome email, where it\u2019s checked first."}</span>}
              <Link href={`/children/welcome?email=${open.welcomeId}`} className="btn-primary" data-open-welcome>{open.templateKey === "settling_update_design" ? "Open the updated visits email" : "Open the welcome email"}</Link>
            </div>
          ) : open && open.templateKey === "staff_update" ? (
            <div className="flex justify-end">
              <Link href="/email/staff-update" className="btn-primary" data-open-staff-update>Open Staff Update</Link>
            </div>
          ) : open && (open.status === "draft" || open.status === "failed") ? (
            <div className="flex justify-end">
              <Link href={`/email/compose?draftId=${open.id}`} className="btn-primary">
                {open.status === "failed" ? "Fix and resend" : "Continue editing"}
              </Link>
            </div>
          ) : undefined
        }
      >
        {open && <MessageDetail m={open} />}
      </Drawer>
    </section>
  );
}
