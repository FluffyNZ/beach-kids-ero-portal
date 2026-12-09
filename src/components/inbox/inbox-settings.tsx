"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { StatusPill } from "@/components/ui/status-pill";
import { confirmInboxView, disconnectInbox, previewInboxView, setInboxAccess, type PreviewResult, type ViewInput } from "@/lib/actions/inbox";
import type { InboxSettings } from "@/lib/data/inbox";
import { inboxFullTime, inboxTime, syncedAgo, viewDescription } from "@/lib/inbox/view";
import { cn } from "@/lib/utils";

function Card({ title, description, children }: { title: string; description?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="card p-4 sm:p-5">
      <h2 className="text-base font-semibold text-charcoal">{title}</h2>
      {description && <p className="mt-0.5 text-sm text-charcoal/70">{description}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Feedback({ tone, text }: { tone: "ready" | "error"; text: string }) {
  return (
    <p role={tone === "error" ? "alert" : "status"} className={cn("text-sm", tone === "error" ? "font-medium text-status-action" : "text-charcoal")}>
      {text}
    </p>
  );
}

// ---------------------------------------------------------------------------

function ConnectionCard({ data }: { data: InboxSettings }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const s = data.status;
  const c = data.connection;
  const ready = data.configured.google && data.configured.key && !data.notReady;

  const readOnly = Boolean(c) && s.state !== "needs_reconnect" && !s.canChange;
  const pill =
    s.state === "ok" && readOnly ? <StatusPill tone="attention">Read-only — reconnect to allow replies</StatusPill>
    : s.state === "ok" ? <StatusPill tone="ready">Connected</StatusPill>
    : s.state === "needs_reconnect" ? <StatusPill tone="action">Needs reconnecting</StatusPill>
    : s.state === "needs_setup" ? <StatusPill tone="attention">Choose emails to share</StatusPill>
    : <StatusPill tone="neutral">Not connected</StatusPill>;

  return (
    <Card
      title="Mailbox"
      description="Connect once with Google. People with access can read, reply, forward, send new emails, mark read or unread, archive and move to Trash. Earlydesk can't delete anything permanently."
    >
      <div className="flex flex-col gap-4" data-inbox-connection={s.state}>
        <div className="flex flex-wrap items-center gap-2">{pill}</div>

        {!data.configured.google || !data.configured.key ? (
          <div className="rounded-xl bg-canvas px-4 py-3 text-sm text-charcoal">
            <p className="font-medium">Google sign-in isn&apos;t set up on the server yet.</p>
            {(!data.configured.google || data.configured.keyProblem === "missing") && (
              <p className="mt-1 text-charcoal/70" data-inbox-missing-settings>
                Missing in Vercel:{" "}
                {[!data.configured.google && "GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET", data.configured.keyProblem === "missing" && "INBOX_TOKEN_ENCRYPTION_KEY"].filter(Boolean).join(", ")}.
              </p>
            )}
            {data.configured.keyProblem === "wrong_length" && (
              <p className="mt-1 text-charcoal/70" data-inbox-key-invalid>
                INBOX_TOKEN_ENCRYPTION_KEY is set but isn&apos;t a 32-byte base64 key. Generate a new one and replace it in Vercel.
              </p>
            )}
          </div>
        ) : data.notReady ? (
          <p className="rounded-xl bg-canvas px-4 py-3 text-sm text-charcoal">The Business Inbox database update (0082) needs applying first.</p>
        ) : null}

        {readOnly && (
          <div className="rounded-xl bg-status-attentionBg px-4 py-3 text-sm text-charcoal" data-upgrade-needed>
            <p className="font-medium">This mailbox was connected read-only.</p>
            <p className="mt-1 text-charcoal/80">
              Reconnect it with Google and approve the new permission to send, archive and move to Trash from Earlydesk. What&apos;s shared and who can see it stay the same.
            </p>
          </div>
        )}
        {c ? (
          <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-[10rem_1fr]">
            <dt className="text-charcoal/70">Connected mailbox</dt>
            <dd className="break-words font-medium text-charcoal" data-inbox-email>{c.email}</dd>
            <dt className="text-charcoal/70">Connected</dt>
            <dd className="text-charcoal">
              {inboxFullTime(c.connectedAt)}
              {c.connectedByName ? ` by ${c.connectedByName}` : ""}
            </dd>
            {s.state === "ok" && (
              <>
                <dt className="text-charcoal/70">Last synced</dt>
                <dd className="text-charcoal">
                  {syncedAgo(s.lastSyncedAt)}
                  {s.problem && <span className="mt-0.5 block text-charcoal/70">Last check failed: {s.problem}</span>}
                </dd>
              </>
            )}
            {s.state === "needs_reconnect" && s.problem && (
              <>
                <dt className="text-charcoal/70">Problem</dt>
                <dd className="text-charcoal">{s.problem}</dd>
              </>
            )}
          </dl>
        ) : (
          <p className="text-sm text-charcoal" data-inbox-no-mailbox>No mailbox is connected.</p>
        )}

        {ready && (
          <div className="flex flex-wrap items-center gap-2">
            <a href="/api/inbox/google/connect" className={c && s.state !== "needs_reconnect" && !readOnly ? "btn-secondary" : "btn-primary"}>
              {c ? "Reconnect with Google" : "Connect with Google"}
            </a>
            {c &&
              (confirming ? (
                <span className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="text-charcoal">Disconnect {c.email}? The inbox disappears from Earlydesk; nothing changes in Gmail.</span>
                  <button
                    type="button"
                    disabled={pending}
                    className="btn-secondary border-status-action/40 text-status-action"
                    onClick={() =>
                      start(async () => {
                        const res = await disconnectInbox();
                        if (!res.success) setError(res.error);
                        else {
                          setConfirming(false);
                          router.refresh();
                        }
                      })
                    }
                  >
                    {pending ? "Disconnecting…" : "Yes, disconnect"}
                  </button>
                  <button type="button" className="btn-ghost" onClick={() => setConfirming(false)}>
                    Cancel
                  </button>
                </span>
              ) : (
                <button type="button" className="btn-ghost" onClick={() => setConfirming(true)}>
                  Disconnect
                </button>
              ))}
          </div>
        )}
        {error && <Feedback tone="error" text={error} />}
        {!c && ready && (
          <p className="text-xs text-charcoal/70">
            You&apos;ll sign in on Google&apos;s own page — the mailbox password is never typed into Earlydesk. Choose the centre&apos;s mailbox in Google&apos;s account list.
          </p>
        )}
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------

function ViewCard({ data }: { data: InboxSettings }) {
  const router = useRouter();
  const c = data.connection!;
  const confirmed = c.viewConfirmedAt ? c.view : null;
  const initial = c.view;
  const [editing, setEditing] = useState(!confirmed);
  const [mode, setMode] = useState<ViewInput["mode"] | null>(confirmed ? confirmed.mode : null);
  const otherAddress = initial?.mode === "address" && !data.choices.addresses.includes(initial.address) ? initial.address : "";
  const [address, setAddress] = useState(initial?.mode === "address" ? (otherAddress ? "__other__" : initial.address) : data.choices.addresses.find((a) => a !== c.email) ?? data.choices.addresses[0] ?? "__other__");
  const [other, setOther] = useState(otherAddress);
  const [labelId, setLabelId] = useState(initial?.mode === "label" ? initial.labelId : data.choices.labels[0]?.id ?? "");
  const [preview, setPreview] = useState<Extract<PreviewResult, { success: true }> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const input = (): ViewInput | null => {
    if (mode === "mailbox") return { mode };
    if (mode === "address") return { mode, address: address === "__other__" ? other : address };
    if (mode === "label") return { mode, labelId, labelName: data.choices.labels.find((l) => l.id === labelId)?.name ?? "" };
    return null;
  };
  const choose = (m: ViewInput["mode"]) => {
    setMode(m);
    setPreview(null);
    setError(null);
  };

  if (!editing && confirmed) {
    return (
      <Card title="What's shared" description="Only these emails appear in Earlydesk — on Home, in the sidebar count and in Business Inbox.">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm font-medium text-charcoal" data-inbox-view>
            {viewDescription(confirmed)}
          </p>
          <button type="button" className="btn-secondary" onClick={() => setEditing(true)}>
            Change
          </button>
        </div>
        <p className="mt-2 text-xs text-charcoal/70">Confirmed {c.viewConfirmedAt ? inboxFullTime(c.viewConfirmedAt) : ""}.</p>
      </Card>
    );
  }

  const option = (m: ViewInput["mode"], title: string, help: string, extra?: React.ReactNode) => (
    <label className={cn("flex cursor-pointer gap-3 rounded-xl border px-4 py-3", mode === m ? "border-lilac-300 bg-lilac-50" : "border-charcoal/10")}>
      <input type="radio" name="inbox_view" className="mt-1 h-4 w-4" checked={mode === m} onChange={() => choose(m)} value={m} />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-charcoal">{title}</span>
        <span className="block text-sm text-charcoal/70">{help}</span>
        {mode === m && extra && <span className="mt-2 block">{extra}</span>}
      </span>
    </label>
  );

  return (
    <Card
      title="Choose which emails are shared"
      description={
        confirmed
          ? "Preview a new choice before it replaces the current one."
          : "Nothing from this mailbox shows in Earlydesk until you preview and confirm this."
      }
    >
      <div className="flex flex-col gap-3" data-inbox-view-chooser>
        {data.choices.error && <Feedback tone="error" text={data.choices.error} />}
        {option(
          "address",
          "Only emails to the centre address",
          "Use this if the centre address is an alias of, or forwards into, someone's own work inbox. Their other email stays private.",
          <span className="flex flex-col gap-2">
            <select className="input max-w-md" value={address} onChange={(e) => { setAddress(e.target.value); setPreview(null); }} aria-label="Centre address">
              {data.choices.addresses.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
              <option value="__other__">Another address…</option>
            </select>
            {address === "__other__" && (
              <input className="input max-w-md" type="email" placeholder="hello@beachkids.co.nz" value={other} onChange={(e) => { setOther(e.target.value); setPreview(null); }} aria-label="Centre email address" />
            )}
          </span>
        )}
        {option(
          "label",
          "Only emails with a Gmail label",
          "Use this if a Gmail filter already labels the centre's email.",
          data.choices.labels.length ? (
            <select className="input max-w-md" value={labelId} onChange={(e) => { setLabelId(e.target.value); setPreview(null); }} aria-label="Gmail label">
              {data.choices.labels.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          ) : (
            <span className="text-sm text-charcoal/70">This mailbox has no labels of its own.</span>
          )
        )}
        {option("mailbox", "Everything in this mailbox's Inbox", `Only if ${c.email} belongs to the centre itself, not to a person.`)}

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            className="btn-secondary"
            disabled={!mode || pending}
            onClick={() => {
              const i = input();
              if (!i) return;
              setError(null);
              start(async () => {
                const res = await previewInboxView(i);
                if (res.success) setPreview(res);
                else {
                  setPreview(null);
                  setError(res.error);
                }
              });
            }}
          >
            {pending && !preview ? "Checking…" : "Preview"}
          </button>
          {confirmed && (
            <button type="button" className="btn-ghost" onClick={() => { setEditing(false); setPreview(null); setMode(confirmed.mode); }}>
              Cancel
            </button>
          )}
        </div>
        {error && <Feedback tone="error" text={error} />}

        {preview && (
          <div className="rounded-xl border border-charcoal/10 bg-canvas p-4" data-inbox-preview>
            <p className="text-sm font-medium text-charcoal">
              {preview.description}: {preview.capped ? "more than 100" : preview.count} {preview.count === 1 ? "conversation" : "conversations"} in the Inbox now.
            </p>
            {preview.sample.length > 0 ? (
              <>
                <p className="mt-1 text-xs text-charcoal/70">The newest {preview.sample.length} — check these belong to Beach Kids:</p>
                <ul className="mt-2 divide-y divide-charcoal/10 rounded-lg bg-white">
                  {preview.sample.map((m) => (
                    <li key={m.threadId} className="flex items-baseline justify-between gap-3 px-3 py-2 text-sm">
                      <span className="min-w-0">
                        <span className="block truncate font-medium text-charcoal">{m.fromName}</span>
                        <span className="block truncate text-charcoal/80">{m.subject}</span>
                      </span>
                      <span className="shrink-0 text-xs text-charcoal/70">{inboxTime(m.at)}</span>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="mt-1 text-xs text-charcoal/70">Nothing matches yet. You can still confirm — new emails that match will appear.</p>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                className="btn-primary"
                disabled={pending}
                onClick={() => {
                  const i = input();
                  if (!i) return;
                  start(async () => {
                    const res = await confirmInboxView(i);
                    if (!res.success) setError(res.error);
                    else {
                      setPreview(null);
                      setEditing(false);
                      router.refresh();
                    }
                  });
                }}
              >
                {pending ? "Saving…" : "Share these emails in Earlydesk"}
              </button>
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------

function AccessCard({ data }: { data: InboxSettings }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  return (
    <Card title="Who can see it" description="People with access see Business Inbox in the sidebar, its unread count and the New emails card on Home. Nobody else sees any of them.">
      <ul className="divide-y divide-charcoal/10 rounded-xl border border-charcoal/10" aria-label="Inbox access">
        {data.accounts.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center gap-3 px-4 py-3" data-inbox-access={a.id}>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-charcoal">
                {a.name}
                {a.isYou && <span className="font-normal text-charcoal/70"> (you)</span>}
              </span>
              <span className="block break-words text-sm text-charcoal/70">{a.email}</span>
            </span>
            {a.role === "admin" ? (
              <StatusPill tone="ready">Admin — always</StatusPill>
            ) : (
              <label className="flex items-center gap-2 text-sm text-charcoal">
                <input
                  type="checkbox"
                  className="h-4 w-4"
                  checked={a.hasAccess}
                  disabled={pending && busyId === a.id}
                  onChange={(e) => {
                    const allowed = e.target.checked;
                    setBusyId(a.id);
                    setError(null);
                    start(async () => {
                      const res = await setInboxAccess(a.id, allowed);
                      if (!res.success) setError(res.error);
                      router.refresh();
                    });
                  }}
                />
                Can see the inbox
              </label>
            )}
          </li>
        ))}
      </ul>
      {error && <div className="mt-2"><Feedback tone="error" text={error} /></div>}
    </Card>
  );
}

export function InboxSettingsView({ data, notice }: { data: InboxSettings; notice: { tone: "ready" | "error"; text: string } | null }) {
  return (
    <div className="flex flex-col gap-4">
      {notice && (
        <div className={cn("rounded-xl px-4 py-3", notice.tone === "error" ? "bg-status-actionBg" : "bg-status-readyBg")}>
          <Feedback tone={notice.tone} text={notice.text} />
        </div>
      )}
      <ConnectionCard data={data} />
      {data.connection && data.status.state !== "needs_reconnect" && <ViewCard data={data} />}
      <AccessCard data={data} />
    </div>
  );
}
