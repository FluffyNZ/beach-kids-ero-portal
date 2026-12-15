import "server-only";

// The one place Earlydesk asks Claude (Anthropic's API) for help. Features
// describe what they want back as a "tool" — an exact structure — and get
// either that structure or a plain-language reason it couldn't be done.
//
// Ground rules:
//   - Needs ANTHROPIC_API_KEY in the app's environment (Vercel). Without it
//     nothing is sent and the feature says AI help isn't switched on; every
//     screen still works by hand.
//   - Nothing sent or received is logged or stored here.
//   - Callers check what comes back before anyone sees it: the AI only ever
//     suggests; a person confirms.

export type AiSpeed = "quick" | "careful";

/** Quick: short jobs (organising a typed note). Careful: reading pages and
 * screenshots, where numbers matter. Either can be changed in Vercel with
 * ANTHROPIC_QUICK_MODEL / ANTHROPIC_CAREFUL_MODEL. */
export const AI_MODELS: Record<AiSpeed, string> = { quick: "claude-haiku-5-5", careful: "claude-sonnet-5-5" };

export function modelFor(speed: AiSpeed): string {
  const set = speed === "quick" ? process.env.ANTHROPIC_QUICK_MODEL : process.env.ANTHROPIC_CAREFUL_MODEL;
  return set?.trim() || AI_MODELS[speed];
}

export type AiContent = { type: "text"; text: string } | { type: "image"; mediaType: "image/jpeg" | "image/png" | "image/webp"; base64: string };

export type AiTool = { name: string; description: string; input_schema: Record<string, unknown> };

/** Tokens Anthropic counted for the request (for cost estimates). */
export type AiUsage = { inputTokens: number; outputTokens: number };

export type AiResult = { ok: true; data: unknown; usage?: AiUsage; model?: string } | { ok: false; error: string; notConfigured?: boolean; usage?: AiUsage; model?: string };

function usageOf(reply: unknown): AiUsage | undefined {
  const u = (reply as { usage?: { input_tokens?: unknown; output_tokens?: unknown } })?.usage;
  if (!u) return undefined;
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  return { inputTokens: n(u.input_tokens), outputTokens: n(u.output_tokens) };
}

const API_URL = "https://api.anthropic.com/v1/messages";

/** The tool's answer in Claude's reply, or null if it didn't use the tool. */
export function readToolInput(reply: unknown, toolName: string): unknown | null {
  const content = (reply as { content?: unknown })?.content;
  if (!Array.isArray(content)) return null;
  const block = content.find((b: any) => b?.type === "tool_use" && b?.name === toolName) as { input?: unknown } | undefined;
  return block && block.input && typeof block.input === "object" ? block.input : null;
}

/** The key as stored in Vercel, without stray spaces, line breaks or quote
 * marks that can come along when it's pasted. null when there isn't one. */
export function cleanKey(raw: string | undefined | null): string | null {
  const key = (raw ?? "").trim().replace(/^["']+|["']+$/g, "").trim();
  return key || null;
}

/** Anthropic's own short reason, if it gave one — never anything that looks like a key. */
function anthropicReason(body: string): string {
  let message = "";
  try {
    message = String(JSON.parse(body)?.error?.message ?? "");
  } catch {
    message = "";
  }
  message = message.replace(/sk-ant-[A-Za-z0-9_-]+/g, "[key]").replace(/\s+/g, " ").trim();
  return message ? ` Anthropic said: “${message.slice(0, 160)}${message.length > 160 ? "…" : ""}”` : "";
}

/** What to tell staff when Anthropic says no. */
export function aiErrorMessage(status: number, body: string): string {
  if (/credit balance/i.test(body)) return "The Anthropic account is out of credit. Add credit in Anthropic's console, then try again.";
  if (status === 401)
    return `The AI key isn't valid. In Anthropic's console, check the key is still active (or create a new one), put it in ANTHROPIC_API_KEY in Vercel, then redeploy.${anthropicReason(body)}`;
  if (status === 403) return `The AI key is not allowed to do this. Check the key's workspace and limits in Anthropic's console.${anthropicReason(body)}`;
  if (status === 404) return `The AI model isn't available to this Anthropic account.${anthropicReason(body)}`;
  if (status === 429 || status === 529 || status === 503) return "AI help is busy right now. Try again in a minute.";
  return `AI help couldn't be reached (error ${status}). Try again in a moment.${anthropicReason(body)}`;
}

/** Models that have refused a forced tool ("tool_choice … not supported for
 * this model"), so they're asked without forcing from then on. Per server
 * instance; it only saves a wasted request. */
const FORCED_TOOL_REFUSED = new Set<string>();

export function isForcedToolRefusal(status: number, body: string): boolean {
  return status === 400 && /tool_choice/i.test(body) && /not supported/i.test(body);
}

/** When a model wasn't forced to use the tool and answered in text instead:
 * the JSON object in that text, if there is one. Callers check it as they
 * would the tool's answer. */
export function readJsonAnswer(reply: unknown): unknown | null {
  const content = (reply as { content?: unknown })?.content;
  if (!Array.isArray(content)) return null;
  const text = content.filter((b: any) => b?.type === "text" && typeof b.text === "string").map((b: any) => b.text).join("\n");
  const start = text.indexOf("{"), end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const v = JSON.parse(text.slice(start, end + 1));
    return v && typeof v === "object" && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

export async function askClaudeWithTool(args: {
  /** Shown in messages, e.g. "Organise". */
  feature: string;
  speed: AiSpeed;
  system: string;
  content: AiContent[];
  tool: AiTool;
  maxTokens?: number;
  timeoutMs?: number;
  /** A specific model (AI writing's setting) instead of the speed's default. */
  model?: string;
}): Promise<AiResult> {
  const key = cleanKey(process.env.ANTHROPIC_API_KEY);
  if (!key) {
    return { ok: false, notConfigured: true, error: `${args.feature} isn't switched on: there's no ANTHROPIC_API_KEY in the app's settings. You can still do this by hand.` };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), args.timeoutMs ?? 30_000);
  const model = args.model ?? modelFor(args.speed);
  const send = (forced: boolean) =>
    fetch(API_URL, {
      method: "POST",
      signal: controller.signal,
      headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        model,
        max_tokens: args.maxTokens ?? 2000,
        // Some newer models won't be made to use a tool; they're asked to instead.
        system: forced ? args.system : `${args.system}\n\nAnswer only by calling the ${args.tool.name} tool, exactly once. Don't reply in plain text.`,
        tools: [args.tool],
        tool_choice: forced ? { type: "tool", name: args.tool.name } : { type: "auto" },
        messages: [
          {
            role: "user",
            content: args.content.map((c) => (c.type === "text" ? { type: "text", text: c.text } : { type: "image", source: { type: "base64", media_type: c.mediaType, data: c.base64 } })),
          },
        ],
      }),
    });
  try {
    let forced = !FORCED_TOOL_REFUSED.has(model);
    let response = await send(forced);
    if (!response.ok) {
      const body = await response.text().catch(() => "");
      if (!(forced && isForcedToolRefusal(response.status, body))) return { ok: false, error: aiErrorMessage(response.status, body) };
      // This model doesn't allow a forced tool: remember that and ask again without forcing it.
      FORCED_TOOL_REFUSED.add(model);
      forced = false;
      response = await send(false);
      if (!response.ok) {
        const again = await response.text().catch(() => "");
        return { ok: false, error: aiErrorMessage(response.status, again) };
      }
    }
    const reply = await response.json().catch(() => null);
    const usage = usageOf(reply);
    if ((reply as { stop_reason?: string })?.stop_reason === "max_tokens") return { ok: false, usage, model, error: `That was too much to ${args.feature.toLowerCase()} in one go. Try a shorter piece.` };
    const data = readToolInput(reply, args.tool.name) ?? (forced ? null : readJsonAnswer(reply));
    if (!data) return { ok: false, usage, model, error: "AI help didn't give a usable answer. Try again, or do this by hand." };
    return { ok: true, data, usage, model };
  } catch (err) {
    if ((err as { name?: string })?.name === "AbortError") return { ok: false, error: "AI help took too long to answer. Try again." };
    return { ok: false, error: "AI help couldn't be reached. Check the connection and try again." };
  } finally {
    clearTimeout(timer);
  }
}
