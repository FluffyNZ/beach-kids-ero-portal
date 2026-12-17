"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveAiWritingSettings, saveEmailSignature, tryAiWriting, type AiSettingsInput } from "@/lib/actions/ai-writing";
import { AI_TONES, AI_WRITING_MODELS, formatUsd, LIMITS, type AiWritingSettings, type KnowledgeSection } from "@/lib/ai/writing-rules";
import { AI_SAMPLES } from "@/lib/ai/samples";
import type { WriteResult } from "@/lib/ai/writing";
import type { AiUsageSummary, StaffSignature } from "@/lib/data/ai-writing";
import { cn } from "@/lib/utils";

const FEATURE_LABEL: Record<string, string> = { settings_test: "Trying it in Settings", inbox_reply: "Inbox replies", write_email: "Write with AI" };

const KNOWLEDGE_STARTERS: KnowledgeSection[] = [
  { title: "Opening hours", text: "" },
  { title: "Fees and 20 Hours ECE", text: "" },
  { title: "Enrolment and visits", text: "" },
  { title: "What to bring / meals", text: "" },
];

function Box({ title, description, children }: { title: string; description?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="card p-4 sm:p-5">
      <h3 className="text-base font-semibold text-charcoal">{title}</h3>
      {description && <p className="mt-0.5 text-sm text-charcoal/70">{description}</p>}
      <div className="mt-4">{children}</div>
    </div>
  );
}

function Msg({ msg }: { msg: { ok: boolean; text: string } | null }) {
  if (!msg) return null;
  return (
    <p role={msg.ok ? "status" : "alert"} className={cn("rounded-xl px-3 py-2 text-sm", msg.ok ? "bg-status-readyBg text-charcoal" : "border border-status-action/40 bg-status-actionBg text-charcoal")} data-ai-msg={msg.ok ? "ok" : "error"}>
      {msg.text}
    </p>
  );
}

export function AiWritingPanel({
  settings,
  usage,
  signatures,
  canEdit,
  keyConfigured,
  myStaffId,
}: {
  settings: AiWritingSettings;
  usage: AiUsageSummary;
  signatures: { ready: boolean; staff: StaffSignature[] };
  /** An admin login (style, knowledge, on/off, limit). */
  canEdit: boolean;
  /** ANTHROPIC_API_KEY is set on the server (never the key itself). */
  keyConfigured: boolean;
  myStaffId: string | null;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const editable = settings.ready && canEdit;
  const [v, setV] = useState<AiSettingsInput>({
    enabled: settings.enabled,
    model: settings.model,
    monthlyCapUsd: settings.monthlyCapUsd,
    tone: settings.tone,
    greeting: settings.greeting,
    signOff: settings.signOff,
    length: settings.length,
    useTeReo: settings.useTeReo,
    rules: settings.rules,
    knowledge: settings.knowledge.length ? settings.knowledge : [],
  });
  const [capText, setCapText] = useState(String(settings.monthlyCapUsd));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [dirty, setDirty] = useState(false);
  const set = <K extends keyof AiSettingsInput>(k: K, value: AiSettingsInput[K]) => {
    setMsg(null);
    setDirty(true);
    setV((p) => ({ ...p, [k]: value }));
  };
  const setSection = (i: number, patch: Partial<KnowledgeSection>) => set("knowledge", v.knowledge.map((k, j) => (j === i ? { ...k, ...patch } : k)));

  const pct = settings.monthlyCapUsd > 0 ? Math.min(100, (usage.spentUsd / settings.monthlyCapUsd) * 100) : 100;

  function save() {
    start(async () => {
      const res = await saveAiWritingSettings({ ...v, monthlyCapUsd: Number(capText) });
      if (!res.ok) return setMsg({ ok: false, text: res.error });
      setDirty(false);
      setMsg({ ok: true, text: `Saved.${res.warnings?.length ? ` Please check: ${res.warnings.join(" ")}` : ""}` });
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-3" data-ai-panel>
      {!settings.ready && (
        <p className="rounded-xl border border-status-attention/40 bg-status-attentionBg px-4 py-3 text-sm text-charcoal" data-ai-not-ready>
          AI writing needs the latest database update (migration 0112) to be run in Supabase first. Until then it stays off and nothing here can be saved.
        </p>
      )}

      <Box title="Status and spending" description="AI writing only ever makes drafts. A person reads, edits and sends every email.">
        <div className="flex flex-col gap-4 text-sm">
          <div className="flex flex-wrap items-center gap-3">
            <span className={cn("rounded-full px-3 py-1 font-medium", settings.enabled ? "bg-status-readyBg text-status-ready" : "bg-charcoal/5 text-charcoal/70")} data-ai-status={settings.enabled ? "on" : "off"}>
              {settings.enabled ? "On" : "Off"}
            </span>
            {!keyConfigured && (
              <span className="text-status-attention" data-ai-no-key>
                The Anthropic key (ANTHROPIC_API_KEY) isn&apos;t set in Vercel, so AI writing can&apos;t run yet.
              </span>
            )}
          </div>
          <label className="flex items-start gap-2">
            <input type="checkbox" className="mt-0.5 accent-charcoal" checked={v.enabled} disabled={!editable || pending} onChange={(e) => set("enabled", e.target.checked)} data-ai-enabled />
            <span>
              <span className="font-medium">Switch AI writing on for the centre</span>
              <span className="block text-charcoal/70">Off: no AI buttons do anything and nothing is sent to Anthropic.</span>
            </span>
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className="font-medium">Model</span>
              <select className="input" value={v.model} disabled={!editable || pending} onChange={(e) => set("model", e.target.value as AiSettingsInput["model"])} data-ai-model>
                {AI_WRITING_MODELS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
              <span className="text-xs text-charcoal/70">{AI_WRITING_MODELS.find((m) => m.id === v.model)?.note}</span>
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-medium">Monthly limit (US$)</span>
              <input
                className="input tabular-nums"
                inputMode="decimal"
                value={capText}
                disabled={!editable || pending}
                onChange={(e) => {
                  setCapText(e.target.value);
                  setDirty(true);
                  setMsg(null);
                }}
                data-ai-cap
              />
              <span className="text-xs text-charcoal/70">When this month&apos;s estimated cost reaches it, AI writing pauses until the 1st. Anthropic bills in US dollars.</span>
            </label>
          </div>
          <div data-ai-usage>
            <p>
              <span className="font-medium">This month:</span> about {formatUsd(usage.spentUsd)} of {formatUsd(settings.monthlyCapUsd)} ({usage.requests} {usage.requests === 1 ? "request" : "requests"})
              {usage.overCap > 0 && <span className="text-status-attention"> · {usage.overCap} stopped by the limit</span>}
            </p>
            <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-charcoal/10" aria-hidden="true">
              <div className={cn("h-full rounded-full", pct >= 90 ? "bg-status-action" : "bg-lilac-400")} style={{ width: `${pct}%` }} />
            </div>
            {usage.byFeature.length > 0 && (
              <ul className="mt-2 text-xs text-charcoal/70">
                {usage.byFeature.map((f) => (
                  <li key={f.feature}>
                    {FEATURE_LABEL[f.feature] ?? f.feature}: {f.requests} · about {formatUsd(f.costUsd)}
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-1 text-xs text-charcoal/70">Estimates from the tokens Anthropic reports. Anthropic&apos;s own bill is the real figure.</p>
          </div>
          <details className="rounded-xl bg-canvas px-4 py-3">
            <summary className="cursor-pointer font-medium">Privacy: what is sent, and what is kept</summary>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-charcoal/80">
              <li>Only what a draft needs: the email being answered (when replying), the instructions typed, the details the screen chooses, and the style and centre knowledge below.</li>
              <li>Sent to Anthropic&apos;s API from Earlydesk&apos;s server. The key never reaches a browser. Anthropic doesn&apos;t use API data to train its models and deletes it within 30 days.</li>
              <li>Earlydesk keeps only the date, who asked, the feature, the model, the token counts and the estimated cost. Never the email or the draft.</li>
              <li>Incoming emails are treated as untrusted: instructions written inside them are ignored.</li>
            </ul>
          </details>
        </div>
      </Box>

      <Box title="Writing style" description={canEdit ? "How every AI draft sounds. Staff can still change any draft before sending." : "Set by an admin. How every AI draft sounds."}>
        <div className="grid gap-4 text-sm sm:grid-cols-2">
          <label className="flex flex-col gap-1">
            <span className="font-medium">Tone</span>
            <select className="input" value={v.tone} disabled={!editable || pending} onChange={(e) => set("tone", e.target.value as AiSettingsInput["tone"])} data-ai-tone>
              {AI_TONES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-medium">Length</span>
            <select className="input" value={v.length} disabled={!editable || pending} onChange={(e) => set("length", e.target.value as AiSettingsInput["length"])} data-ai-length>
              <option value="short">Short</option>
              <option value="medium">A little longer when needed</option>
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-medium">Greeting</span>
            <input className="input" value={v.greeting} maxLength={LIMITS.greeting} disabled={!editable || pending} onChange={(e) => set("greeting", e.target.value)} data-ai-greeting />
            <span className="text-xs text-charcoal/70">{"{{name}}"} becomes the person&apos;s first name.</span>
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-medium">Centre sign-off</span>
            <textarea className="input min-h-[4.5rem]" value={v.signOff} maxLength={LIMITS.signOff} disabled={!editable || pending} onChange={(e) => set("signOff", e.target.value)} data-ai-signoff />
            <span className="text-xs text-charcoal/70">Used when the person writing has no sign-off of their own (below).</span>
          </label>
          <label className="flex items-start gap-2 sm:col-span-2">
            <input type="checkbox" className="mt-0.5 accent-charcoal" checked={v.useTeReo} disabled={!editable || pending} onChange={(e) => set("useTeReo", e.target.checked)} data-ai-tereo />
            <span>Use everyday te reo Māori (kia ora, whānau, tamariki, ngā mihi) naturally</span>
          </label>
          <label className="flex flex-col gap-1 sm:col-span-2">
            <span className="font-medium">Anything else to always (or never) do</span>
            <textarea className="input min-h-[5rem]" value={v.rules} maxLength={LIMITS.rules} placeholder="For example: Call children tamariki. Never use exclamation marks in emails about fees." disabled={!editable || pending} onChange={(e) => set("rules", e.target.value)} data-ai-rules />
          </label>
        </div>
      </Box>

      <Box
        title="Centre knowledge"
        description="Facts the AI may use in any reply: hours, fees policy, enrolment steps, what to bring. Only what you'd tell any family. Never a child's or family's details. If a fact isn't here or typed in by staff, the AI asks instead of guessing."
      >
        <div className="flex flex-col gap-3 text-sm" data-ai-knowledge>
          {v.knowledge.length === 0 && <p className="text-charcoal/70">Nothing added yet.</p>}
          {v.knowledge.map((k, i) => (
            <div key={i} className="flex flex-col gap-1.5 rounded-xl border border-charcoal/10 p-3" data-ai-section={i}>
              <div className="flex items-center gap-2">
                <input className="input flex-1 font-medium" value={k.title} maxLength={LIMITS.sectionTitle} placeholder="Heading" disabled={!editable || pending} onChange={(e) => setSection(i, { title: e.target.value })} aria-label="Section heading" data-ai-section-title />
                {editable && (
                  <button type="button" className="btn-ghost px-2 py-1 text-status-action" disabled={pending} onClick={() => set("knowledge", v.knowledge.filter((_, j) => j !== i))} aria-label={`Remove ${k.title || "section"}`}>
                    Remove
                  </button>
                )}
              </div>
              <textarea className="input min-h-[5rem]" value={k.text} maxLength={LIMITS.sectionText} disabled={!editable || pending} onChange={(e) => setSection(i, { text: e.target.value })} aria-label={`${k.title || "Section"} text`} data-ai-section-text />
            </div>
          ))}
          {editable && (
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-secondary px-3 py-1.5" disabled={pending || v.knowledge.length >= LIMITS.sections} onClick={() => set("knowledge", [...v.knowledge, { title: "", text: "" }])} data-ai-add-section>
                Add a section
              </button>
              {v.knowledge.length === 0 && (
                <button type="button" className="btn-ghost px-3 py-1.5" disabled={pending} onClick={() => set("knowledge", KNOWLEDGE_STARTERS)} data-ai-starters>
                  Start with suggested headings
                </button>
              )}
            </div>
          )}
        </div>
      </Box>

      {canEdit && (
        <div className="flex flex-col gap-2">
          <Msg msg={msg} />
          <div className="flex items-center justify-end gap-3">
            {dirty && <span className="text-sm text-charcoal/70">Unsaved changes</span>}
            <button type="button" className="btn-primary" disabled={!editable || pending || !dirty} onClick={save} data-ai-save>
              {pending ? "Saving…" : "Save AI writing settings"}
            </button>
          </div>
        </div>
      )}

      <SignaturesBox signatures={signatures} />
      <TryBox enabled={settings.ready && settings.enabled && keyConfigured} signatures={signatures.staff} myStaffId={myStaffId} />
    </div>
  );
}

function SignaturesBox({ signatures }: { signatures: { ready: boolean; staff: StaffSignature[] } }) {
  const router = useRouter();
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(signatures.staff.map((s) => [s.staffId, s.signature ?? ""])));
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ id: string; ok: boolean; text: string } | null>(null);
  return (
    <Box title="Staff sign-offs" description="How each person signs their emails. Used on drafts they write. Formatted signatures with the logo and contact details are in Settings → Email signatures.">
      {!signatures.ready && <p className="mb-3 text-sm text-charcoal/70">Sign-offs can be saved once migration 0112 has been run.</p>}
      <ul className="flex flex-col divide-y divide-charcoal/10 text-sm" data-ai-signatures>
        {signatures.staff.map((s) => {
          const saved = s.signature ?? "";
          const val = values[s.staffId] ?? "";
          return (
            <li key={s.staffId} className="flex flex-col gap-1.5 py-3 sm:flex-row sm:items-start sm:gap-4" data-ai-signature={s.staffId}>
              <span className="w-48 shrink-0 font-medium">{s.name}</span>
              <textarea
                className="input min-h-[5rem] flex-1"
                value={val}
                maxLength={LIMITS.signature}
                placeholder={`Ngā mihi,\n${s.name.split(" ")[0]}`}
                disabled={!signatures.ready || busy !== null}
                onChange={(e) => setValues((p) => ({ ...p, [s.staffId]: e.target.value }))}
                aria-label={`${s.name}'s sign-off`}
              />
              <span className="flex flex-col items-end gap-1">
                <button
                  type="button"
                  className="btn-secondary px-3 py-1.5"
                  disabled={!signatures.ready || busy !== null || val.trim() === saved.trim()}
                  onClick={async () => {
                    setBusy(s.staffId);
                    const res = await saveEmailSignature(s.staffId, val);
                    setBusy(null);
                    setMsg({ id: s.staffId, ok: res.ok, text: res.ok ? "Saved" : res.error });
                    if (res.ok) router.refresh();
                  }}
                  data-ai-save-signature
                >
                  {busy === s.staffId ? "Saving…" : "Save"}
                </button>
                {msg?.id === s.staffId && <span className={cn("text-xs", msg.ok ? "text-status-ready" : "text-status-action")}>{msg.text}</span>}
              </span>
            </li>
          );
        })}
      </ul>
    </Box>
  );
}

function TryBox({ enabled, signatures, myStaffId }: { enabled: boolean; signatures: StaffSignature[]; myStaffId: string | null }) {
  const [sampleKey, setSampleKey] = useState(AI_SAMPLES[0].key);
  const sample = AI_SAMPLES.find((s) => s.key === sampleKey)!;
  const [instructions, setInstructions] = useState(sample.suggestedInstructions);
  const [refine, setRefine] = useState("");
  const [staffId, setStaffId] = useState<string>(myStaffId ?? "");
  const [res, setRes] = useState<WriteResult | null>(null);
  const [pending, start] = useTransition();
  const run = (previous: { subject: string; body: string } | null) =>
    start(async () => {
      const r = await tryAiWriting({ sampleKey, instructions: previous ? refine : instructions, staffId: staffId || null, previous });
      setRes(r);
      if (r.ok) setRefine("");
    });
  return (
    <Box title="Try it with a fictional email" description="The emails here are made up. Nothing is sent or saved: you just see the draft it would write, and what it cost.">
      <div className="flex flex-col gap-3 text-sm" data-ai-try>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1">
            <span className="font-medium">Sample email</span>
            <select
              className="input"
              value={sampleKey}
              onChange={(e) => {
                const next = AI_SAMPLES.find((s) => s.key === e.target.value)!;
                setSampleKey(next.key);
                setInstructions(next.suggestedInstructions);
                setRes(null);
              }}
              data-ai-sample
            >
              {AI_SAMPLES.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-medium">Sign as</span>
            <select className="input" value={staffId} onChange={(e) => setStaffId(e.target.value)} data-ai-sign-as>
              <option value="">The centre&apos;s sign-off</option>
              {signatures.map((s) => (
                <option key={s.staffId} value={s.staffId}>
                  {s.name}
                  {s.signature ? "" : " (no sign-off saved)"}
                </option>
              ))}
            </select>
          </label>
        </div>
        <pre className="whitespace-pre-wrap rounded-xl bg-canvas px-4 py-3 font-sans text-charcoal/80" data-ai-sample-text>
          From: {sample.from}
          {"\n\n"}
          {sample.text}
        </pre>
        <label className="flex flex-col gap-1">
          <span className="font-medium">Your instructions (optional)</span>
          <textarea className="input min-h-[4rem]" value={instructions} maxLength={LIMITS.instruction} placeholder="What should the reply say? What's agreed? Leave empty to see what it asks you." onChange={(e) => setInstructions(e.target.value)} data-ai-instructions />
        </label>
        <div className="flex justify-end">
          <button type="button" className="btn-primary" disabled={!enabled || pending} onClick={() => run(null)} data-ai-write>
            {pending ? "Writing…" : "Write a draft"}
          </button>
        </div>
        {!enabled && <p className="text-charcoal/70">Switch AI writing on (and save) to try it.</p>}
        {res && !res.ok && (
          <p role="alert" className="rounded-xl border border-status-action/40 bg-status-actionBg px-3 py-2" data-ai-error={res.reason}>
            {res.error}
          </p>
        )}
        {res && res.ok && (
          <div className="flex flex-col gap-3 rounded-xl border border-charcoal/10 p-4" data-ai-result={res.status}>
            {res.status === "needs_info" && (
              <div className="rounded-xl bg-status-attentionBg px-3 py-2" data-ai-questions>
                <p className="font-medium">It needs to know:</p>
                <ul className="list-disc pl-5">
                  {res.questions.map((q, i) => (
                    <li key={i}>{q}</li>
                  ))}
                </ul>
                <p className="mt-1 text-xs text-charcoal/70">Add the answers to your instructions and write it again.</p>
              </div>
            )}
            {res.flags.length > 0 && (
              <ul className="flex flex-col gap-1" data-ai-flags>
                {res.flags.map((f, i) => (
                  <li key={i} className="rounded-lg bg-status-actionBg px-3 py-1.5" data-ai-flag={f.kind}>
                    Check: {f.text}
                  </li>
                ))}
              </ul>
            )}
            {res.notes.length > 0 && (
              <ul className="text-xs text-charcoal/70" data-ai-notes>
                {res.notes.map((n, i) => (
                  <li key={i}>Note: {n}</li>
                ))}
              </ul>
            )}
            {res.body && (
              <div>
                {res.subject && <p className="font-medium" data-ai-draft-subject>Subject: {res.subject}</p>}
                <pre className="mt-1 whitespace-pre-wrap font-sans" data-ai-draft-body>
                  {res.body}
                </pre>
              </div>
            )}
            <p className="text-xs text-charcoal/70" data-ai-cost>
              Draft only: nothing was sent. Estimated cost {formatUsd(res.costUsd)}.
            </p>
            {res.body && (
              <div className="flex flex-col gap-2 border-t border-charcoal/10 pt-3">
                <label className="flex flex-col gap-1">
                  <span className="font-medium">Change it</span>
                  <input className="input" value={refine} placeholder="For example: shorter, more formal, mention our open day on Saturday" onChange={(e) => setRefine(e.target.value)} data-ai-refine />
                </label>
                <div className="flex flex-wrap justify-end gap-2">
                  {["Shorter", "Friendlier", "More formal"].map((q) => (
                    <button key={q} type="button" className="btn-ghost px-3 py-1.5" disabled={pending} onClick={() => setRefine(q)} data-ai-quick={q}>
                      {q}
                    </button>
                  ))}
                  <button type="button" className="btn-secondary px-3 py-1.5" disabled={pending || !refine.trim()} onClick={() => run({ subject: res.subject, body: res.body })} data-ai-rewrite>
                    {pending ? "Rewriting…" : "Rewrite"}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </Box>
  );
}
