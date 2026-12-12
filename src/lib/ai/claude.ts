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

export type AiResult = { ok: true; data: unknown } | { ok: false; error: string; notConfigured?: boolean };

const API_URL = "https://api.anthropic.com/v1/messages";

/** The tool's answer in Claude's reply, or null if it didn't use the tool. */
export function readToolInput(reply: unknown, toolName: string): unknown | null {
  const content = (reply as { content?: unknown })?.content;
  if (!Array.isArray(content)) return null;
  const block = content.find((b: any) => b?.type === "tool_use" && b?.name === toolName) as { input?: unknown } | undefined;
  return block && block.input && typeof block.input === "object" ? block.input : null;
}

/** What to tell staff when Anthropic says no. */
export function aiErrorMessage(status: number, body: string): string {
  if (status === 401 || status === 403) return "The AI key was refused. Check ANTHROPIC_API_KEY in Vercel.";
  if (/credit balance/i.test(body)) return "The Anthropic account is out of credit. Add credit in Anthropic's console, then try again.";
  if (status === 429 || status === 529 || status === 503) return "AI help is busy right now. Try again in a minute.";
  return `AI help couldn't be reached (error ${status}). Try again in a moment.`;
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
}): Promise<AiResult> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) {
    return { ok: false, notConfigured: true, error: `${args.feature} isn't switched on: there's no ANTHROPIC_API_KEY in the app's settings. You can still do this by hand.` };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), args.timeoutMs ?? 30_000);
  try {
    const response = await fetch(API_URL, {
      method: "POST",
      signal: controller.signal,
      headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        model: modelFor(args.speed),
        max_tokens: args.maxTokens ?? 2000,
        system: args.system,
        tools: [args.tool],
        tool_choice: { type: "tool", name: args.tool.name },
        messages: [
          {
            role: "user",
            content: args.content.map((c) => (c.type === "text" ? { type: "text", text: c.text } : { type: "image", source: { type: "base64", media_type: c.mediaType, data: c.base64 } })),
          },
        ],
      }),
    });
    if (!response.ok) {
      const body = await response.text().catch(() => "");
      return { ok: false, error: aiErrorMessage(response.status, body) };
    }
    const reply = await response.json().catch(() => null);
    if ((reply as { stop_reason?: string })?.stop_reason === "max_tokens") return { ok: false, error: `That was too much to ${args.feature.toLowerCase()} in one go. Try a shorter piece.` };
    const data = readToolInput(reply, args.tool.name);
    if (!data) return { ok: false, error: "AI help didn't give a usable answer. Try again, or do this by hand." };
    return { ok: true, data };
  } catch (err) {
    if ((err as { name?: string })?.name === "AbortError") return { ok: false, error: "AI help took too long to answer. Try again." };
    return { ok: false, error: "AI help couldn't be reached. Check the connection and try again." };
  } finally {
    clearTimeout(timer);
  }
}
