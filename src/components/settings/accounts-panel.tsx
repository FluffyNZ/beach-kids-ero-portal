"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { StatusPill } from "@/components/ui/status-pill";
import { createLogin, createSignInLink, emailSignInLink, setLoginActive, updateLogin } from "@/lib/actions/accounts";
import { checkAccountChange, checkNewLogin, lastSignInLabel, type AccountView, type StaffOption } from "@/lib/accounts";
import { ROLE_LABEL, ROLE_SUMMARY, type AccessRole } from "@/lib/access";
import { cn } from "@/lib/utils";

type Notice = { tone: "ready" | "error"; text: string } | null;

const ROLES: AccessRole[] = ["kaiako", "manager", "admin"];

function NoticeLine({ notice }: { notice: Notice }) {
  if (!notice) return null;
  return (
    <p role={notice.tone === "error" ? "alert" : "status"} className={cn("rounded-lg px-3 py-2 text-sm text-charcoal", notice.tone === "error" ? "bg-status-actionBg" : "bg-status-readyBg")}>
      {notice.text}
    </p>
  );
}

function RoleField({ id, value, onChange, disabled }: { id: string; value: AccessRole; onChange: (r: AccessRole) => void; disabled?: boolean }) {
  return (
    <div>
      <label className="label" htmlFor={id}>
        What they can do
      </label>
      <select id={id} className="input mt-1 min-h-[44px]" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value as AccessRole)} aria-describedby={`${id}-hint`}>
        {ROLES.map((r) => (
          <option key={r} value={r}>
            {ROLE_LABEL[r]}
          </option>
        ))}
      </select>
      <p id={`${id}-hint`} className="mt-1 text-xs text-charcoal/70">
        {ROLE_SUMMARY[value]}
      </p>
    </div>
  );
}

function StaffField({
  id,
  value,
  onChange,
  staff,
  accounts,
  exceptAccountId,
  required,
}: {
  id: string;
  value: string;
  onChange: (id: string) => void;
  staff: StaffOption[];
  accounts: AccountView[];
  exceptAccountId: string | null;
  required: boolean;
}) {
  const taken = new Set(accounts.filter((a) => a.staffId && a.id !== exceptAccountId).map((a) => a.staffId as string));
  const options = staff.filter((s) => (s.current && !taken.has(s.id)) || s.id === value);
  return (
    <div>
      <label className="label" htmlFor={id}>
        Staff member {!required && <span className="font-normal text-charcoal/70">(optional)</span>}
      </label>
      <select id={id} className="input mt-1 min-h-[44px]" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{required ? "Choose a staff member…" : "Not linked to a staff record"}</option>
        {options.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
            {s.current ? "" : " (former)"}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Who can sign in. Admins can add a login, change what it can do, send a
 * sign-in link and turn sign-in off; everyone else sees the list only. */
export function AccountsPanel({ accounts, staff, canManage, state }: { accounts: AccountView[]; staff: StaffOption[]; canManage: boolean; state: "ready" | "needs_update" | "needs_key" }) {
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const usable = canManage && state === "ready";

  return (
    <div className="card overflow-hidden">
      <ul aria-label="Logins" className="divide-y divide-charcoal/10">
        {accounts.map((a) => {
          const signedIn = lastSignInLabel(a.lastSignIn);
          return (
            <li key={a.id} data-account={a.email} className="px-4 py-3 sm:px-5">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-charcoal">
                    {a.name}
                    {a.isYou && <span className="font-normal text-charcoal/70"> (you)</span>}
                  </span>
                  <span className="block break-words text-sm text-charcoal/70">{a.email}</span>
                  <span className="block text-xs text-charcoal/70">
                    {[a.staffName ? `Staff record: ${a.staffName}` : a.role === "kaiako" ? "Not linked to a staff record yet — can't see anything" : null, signedIn].filter(Boolean).join(" · ")}
                  </span>
                </span>
                {!a.active ? <StatusPill tone="action">Sign-in off</StatusPill> : <StatusPill tone={a.role === "admin" ? "ready" : "neutral"}>{ROLE_LABEL[a.role]}</StatusPill>}
                {usable && (
                  <button type="button" className="btn-secondary min-h-[44px]" aria-expanded={open === a.id} aria-controls={`manage-${a.id}`} onClick={() => setOpen(open === a.id ? null : a.id)}>
                    {open === a.id ? "Close" : "Manage"}
                  </button>
                )}
              </div>
              {usable && open === a.id && <ManageLogin account={a} accounts={accounts} staff={staff} />}
            </li>
          );
        })}
      </ul>

      <div className="border-t border-charcoal/10 px-4 py-4 text-sm text-charcoal sm:px-5">
        {usable &&
          (adding ? (
            <AddLogin accounts={accounts} staff={staff} onClose={() => setAdding(false)} />
          ) : (
            <button type="button" className="btn-primary min-h-[44px]" onClick={() => setAdding(true)}>
              Add a login
            </button>
          ))}
        {canManage && state === "needs_update" && (
          <p className="rounded-lg bg-status-attentionBg px-3 py-2">
            Logins can&apos;t be added yet. Earlydesk needs a database update first (files 0095 and 0096) — until it has been run, every login can see everything.
          </p>
        )}
        {canManage && state === "needs_key" && (
          <p className="rounded-lg bg-status-attentionBg px-3 py-2">Logins can&apos;t be added yet: the server&apos;s service key (SUPABASE_SERVICE_ROLE_KEY) isn&apos;t set in Vercel.</p>
        )}
        <dl className={cn("flex flex-col gap-2", (usable || (canManage && state !== "ready")) && "mt-4")}>
          {(["admin", "manager", "kaiako"] as AccessRole[]).map((r) => (
            <div key={r}>
              <dt className="inline font-medium">{ROLE_LABEL[r]}: </dt>
              <dd className="inline">{ROLE_SUMMARY[r]}</dd>
            </div>
          ))}
        </dl>
        {!canManage && <p className="mt-3 text-charcoal/70">Only an admin can add logins or change what they can do.</p>}
      </div>
    </div>
  );
}

function AddLogin({ accounts, staff, onClose }: { accounts: AccountView[]; staff: StaffOption[]; onClose: () => void }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [role, setRole] = useState<AccessRole>("kaiako");
  const [staffId, setStaffId] = useState("");
  const [email, setEmail] = useState("");
  const [notice, setNotice] = useState<Notice>(null);

  function pickStaff(id: string) {
    setStaffId(id);
    const person = staff.find((s) => s.id === id);
    // Start from the email on their staff record, if there is one.
    if (person?.email && !email.trim()) setEmail(person.email);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const problem = checkNewLogin({ email, role, staffId: staffId || null, staff, accounts });
    if (problem) {
      setNotice({ tone: "error", text: problem });
      return;
    }
    setNotice(null);
    startTransition(async () => {
      const result = await createLogin({ email, role, staffId: staffId || null });
      if (!result.success) {
        setNotice({ tone: "error", text: result.error });
        return;
      }
      setNotice({ tone: "ready", text: result.message });
      setEmail("");
      setStaffId("");
      router.refresh();
    });
  }

  return (
    <form onSubmit={submit} aria-label="Add a login" className="flex flex-col gap-4" noValidate>
      <h3 className="text-base font-semibold text-charcoal">Add a login</h3>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <StaffField id="new-login-staff" value={staffId} onChange={pickStaff} staff={staff} accounts={accounts} exceptAccountId={null} required={role === "kaiako"} />
        <div>
          <label className="label" htmlFor="new-login-email">
            Email they&apos;ll sign in with
          </label>
          <input id="new-login-email" type="email" autoComplete="off" className="input mt-1 min-h-[44px]" value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
      </div>
      <RoleField id="new-login-role" value={role} onChange={setRole} />
      <p className="text-sm text-charcoal/70">They choose their own password from a one-time sign-in link, which you send after adding the login. You never see or set it.</p>
      <NoticeLine notice={notice} />
      <div className="flex flex-col-reverse gap-2 sm:flex-row">
        <button type="button" className="btn-ghost min-h-[44px]" onClick={onClose} disabled={pending}>
          {notice?.tone === "ready" ? "Done" : "Cancel"}
        </button>
        <button type="submit" className="btn-primary min-h-[44px]" disabled={pending}>
          {pending ? "Adding…" : "Add login"}
        </button>
      </div>
    </form>
  );
}

function ManageLogin({ account, accounts, staff }: { account: AccountView; accounts: AccountView[]; staff: StaffOption[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [role, setRole] = useState<AccessRole>(account.role);
  const [staffId, setStaffId] = useState(account.staffId ?? "");
  const [notice, setNotice] = useState<Notice>(null);
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirmOff, setConfirmOff] = useState(false);
  const dirty = role !== account.role || staffId !== (account.staffId ?? "");

  function run(task: () => Promise<{ success: true; message: string } | { success: false; error: string }>, after?: () => void) {
    setNotice(null);
    startTransition(async () => {
      const result = await task();
      if (!result.success) {
        setNotice({ tone: "error", text: result.error });
        return;
      }
      setNotice({ tone: "ready", text: result.message });
      after?.();
      router.refresh();
    });
  }

  function save(e: React.FormEvent) {
    e.preventDefault();
    const problem = checkAccountChange({ target: account, next: { role, staffId: staffId || null, active: account.active }, staff, accounts });
    if (problem) {
      setNotice({ tone: "error", text: problem });
      return;
    }
    run(() => updateLogin({ userId: account.id, role, staffId: staffId || null }));
  }

  function getLink() {
    setNotice(null);
    setCopied(false);
    startTransition(async () => {
      const result = await createSignInLink(account.id);
      if (!result.success) {
        setLink(null);
        setNotice({ tone: "error", text: result.error });
        return;
      }
      setLink(result.link);
    });
  }

  async function copy() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setCopied(false);
      setNotice({ tone: "error", text: "Couldn't copy automatically — select the link and copy it." });
    }
  }

  return (
    <div id={`manage-${account.id}`} className="mt-3 flex flex-col gap-5 rounded-xl bg-neutral-50 p-4">
      {account.active && (
        <form onSubmit={save} aria-label={`Access for ${account.name}`} className="flex flex-col gap-4" noValidate>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <RoleField id={`role-${account.id}`} value={role} onChange={setRole} disabled={account.isYou} />
            <StaffField id={`staff-${account.id}`} value={staffId} onChange={setStaffId} staff={staff} accounts={accounts} exceptAccountId={account.id} required={role === "kaiako"} />
          </div>
          {account.isYou && <p className="text-xs text-charcoal/70">You can&apos;t change your own access — another admin has to.</p>}
          <div>
            <button type="submit" className="btn-primary min-h-[44px]" disabled={pending || !dirty}>
              {pending ? "Saving…" : "Save access"}
            </button>
          </div>
        </form>
      )}

      {account.active && (
        <div className="flex flex-col gap-2 border-t border-charcoal/10 pt-4">
          <h4 className="text-sm font-semibold text-charcoal">Sign-in link</h4>
          <p className="text-sm text-charcoal/70">A one-time link for {account.isYou ? "you" : account.name.split(" ")[0]} to choose a new password. It expires soon, and making a new one replaces the last.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-secondary min-h-[44px]" disabled={pending} onClick={getLink}>
              Get link
            </button>
            <button type="button" className="btn-secondary min-h-[44px]" disabled={pending} onClick={() => run(() => emailSignInLink(account.id), () => setLink(null))}>
              Email it to {account.email}
            </button>
          </div>
          {link && (
            <div className="flex flex-col gap-2">
              <p className="text-sm text-charcoal">Send this to them yourself (text or email). Anyone with the link can set this login&apos;s password, so send it only to them.</p>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input id={`link-${account.id}`} readOnly aria-label="Sign-in link" className="input min-h-[44px] flex-1 font-mono text-xs" value={link} onFocus={(e) => e.currentTarget.select()} />
                <button type="button" className="btn-primary min-h-[44px]" onClick={copy}>
                  {copied ? "Copied" : "Copy link"}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {!account.isYou && (
        <div className="flex flex-col gap-2 border-t border-charcoal/10 pt-4">
          <h4 className="text-sm font-semibold text-charcoal">{account.active ? "Turn off sign-in" : "Sign-in is off"}</h4>
          {account.active ? (
            confirmOff ? (
              <>
                <p className="text-sm text-charcoal">Turn off sign-in for {account.name}? They&apos;ll stop seeing anything straight away. Everything they&apos;ve recorded is kept, and you can turn it back on.</p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="btn-danger min-h-[44px]" disabled={pending} onClick={() => run(() => setLoginActive({ userId: account.id, active: false }), () => setConfirmOff(false))}>
                    {pending ? "Turning off…" : "Yes, turn off"}
                  </button>
                  <button type="button" className="btn-secondary min-h-[44px]" disabled={pending} onClick={() => setConfirmOff(false)}>
                    Keep it on
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="text-sm text-charcoal/70">For someone who has left or shouldn&apos;t have access. Their records are kept.</p>
                <div>
                  <button type="button" className="btn-secondary min-h-[44px]" disabled={pending} onClick={() => setConfirmOff(true)}>
                    Turn off sign-in
                  </button>
                </div>
              </>
            )
          ) : (
            <>
              <p className="text-sm text-charcoal/70">{account.name} can&apos;t sign in and sees nothing. Their records are kept.</p>
              <div>
                <button type="button" className="btn-secondary min-h-[44px]" disabled={pending} onClick={() => run(() => setLoginActive({ userId: account.id, active: true }))}>
                  {pending ? "Turning on…" : "Turn sign-in back on"}
                </button>
              </div>
            </>
          )}
        </div>
      )}

      <NoticeLine notice={notice} />
    </div>
  );
}
