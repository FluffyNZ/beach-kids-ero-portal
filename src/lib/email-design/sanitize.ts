// A small allow-list cleaner for the text in design emails. Whatever the
// browser's editor produces (or anyone sends), only these survive:
//   paragraphs, line breaks, bold, italic, underline, links (http, https,
//   mailto, tel), bullet and numbered lists, and coloured text.
// Everything else is dropped or turned into plain text. Output is always
// well-formed, so it can be placed straight into the email.

const BLOCK_TAGS = new Set(["p", "ul", "ol", "li"]);
const INLINE_TAGS = new Set(["strong", "em", "u", "a", "span", "br"]);
const RENAME: Record<string, string> = { b: "strong", i: "em", div: "p", font: "span", h1: "p", h2: "p", h3: "p", h4: "p", h5: "p", h6: "p" };

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Escapes stray characters in text between tags, keeping valid entities. */
function cleanText(t: string): string {
  return t
    .replace(/&(?!(?:[a-z]+|#\d+|#x[0-9a-f]+);)/gi, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export function safeHref(raw: string): string | null {
  const href = raw.trim().replace(/&amp;/g, "&");
  if (/^(https?:\/\/|mailto:|tel:)[^\s"'<>]+$/i.test(href)) return href;
  return null;
}

const NAMED: Record<string, string> = {
  black: "#000000", white: "#ffffff", red: "#ff0000", blue: "#0000ff", green: "#008000",
};
/** "#abc", "#aabbcc", "rgb(1,2,3)" → "#aabbcc"; anything else → null. */
export function normaliseColour(v: string): string | null {
  const s = v.trim().toLowerCase();
  if (NAMED[s]) return NAMED[s];
  let m = s.match(/^#([0-9a-f]{3})$/);
  if (m) return `#${m[1].split("").map((c) => c + c).join("")}`;
  m = s.match(/^#([0-9a-f]{6})$/);
  if (m) return `#${m[1]}`;
  m = s.match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*[\d.]+)?\s*\)$/);
  if (m) return `#${[m[1], m[2], m[3]].map((n) => Math.min(255, Number(n)).toString(16).padStart(2, "0")).join("")}`;
  return null;
}

function attr(attrs: string, name: string): string | null {
  const m = attrs.match(new RegExp(`(?:^|\\s)${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  return m ? (m[2] ?? m[3] ?? m[4] ?? "") : null;
}

function spanStyle(attrs: string): string | null {
  const parts: string[] = [];
  const style = attr(attrs, "style") ?? "";
  const color = style.match(/(?:^|;)\s*color\s*:\s*([^;]+)/i)?.[1] ?? attr(attrs, "color");
  const c = color ? normaliseColour(color) : null;
  if (c) parts.push(`color:${c}`);
  if (/font-weight\s*:\s*(bold|[6-9]00)/i.test(style)) parts.push("font-weight:bold");
  if (/font-style\s*:\s*italic/i.test(style)) parts.push("font-style:italic");
  if (/text-decoration[^;]*underline/i.test(style)) parts.push("text-decoration:underline");
  return parts.length ? parts.join(";") : null;
}

/** Cleans rich text. `inlineOnly` (headings) also removes paragraphs and
 * lists, keeping their words. */
export function sanitizeRichHtml(input: string, opts: { inlineOnly?: boolean } = {}): string {
  const allowed = (t: string) => INLINE_TAGS.has(t) || (!opts.inlineOnly && BLOCK_TAGS.has(t));
  const out: string[] = [];
  // Open tags; "x-dropped" marks one we left out (so its closing tag is ignored too).
  const stack: string[] = [];
  const close = (t: string) => {
    if (!t.endsWith("-dropped")) out.push(`</${t}>`);
  };
  const top = () => stack[stack.length - 1];
  const re = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:\s[^>]*)?\/?)>|([^<]+)|(<)/g;
  let m: RegExpExecArray | null;
  let skipDepth = 0; // inside <script>/<style>
  while ((m = re.exec(input))) {
    if (m[0].startsWith("<!--")) continue;
    if (m[4] !== undefined || m[5] !== undefined) {
      if (skipDepth === 0) out.push(cleanText(m[4] ?? "<"));
      continue;
    }
    const closing = m[1] === "/";
    let tag = m[2].toLowerCase();
    if (tag === "script" || tag === "style" || tag === "head" || tag === "title") {
      skipDepth = Math.max(0, skipDepth + (closing ? -1 : 1));
      continue;
    }
    if (skipDepth) continue;
    tag = RENAME[tag] ?? tag;
    if (!allowed(tag)) {
      // A dropped paragraph or list item still separates words.
      if (opts.inlineOnly && closing && (tag === "p" || tag === "li")) out.push(" ");
      continue;
    }
    if (tag === "br") {
      out.push("<br>");
      continue;
    }
    if (closing) {
      let at = -1;
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i] === tag || stack[i] === `${tag}-dropped`) {
          at = i;
          break;
        }
      }
      if (at === -1) continue;
      while (stack.length > at) close(stack.pop()!);
      continue;
    }
    if (tag === "p" || tag === "ul" || tag === "ol") {
      // Close open inline tags and paragraphs first: these don't nest in them.
      while (stack.length && !["ul", "ol", "li"].includes(top())) close(stack.pop()!);
      // A paragraph inside a list just becomes part of the list.
      if (tag === "p" && stack.length) {
        stack.push("p-dropped");
        continue;
      }
    }
    if (tag === "li") {
      while (stack.length && !["ul", "ol"].includes(top())) close(stack.pop()!);
      if (!stack.length) {
        out.push("<ul>");
        stack.push("ul");
      }
    }
    if (tag === "a") {
      const href = safeHref(attr(m[3], "href") ?? "");
      if (!href || stack.includes("a")) {
        stack.push("a-dropped");
        continue;
      }
      out.push(`<a href="${escapeHtml(href)}">`);
      stack.push("a");
      continue;
    }
    if (tag === "span") {
      const style = spanStyle(m[3]);
      if (!style) {
        stack.push("span-dropped");
        continue;
      }
      out.push(`<span style="${style}">`);
      stack.push("span");
      continue;
    }
    out.push(`<${tag}>`);
    stack.push(tag);
  }
  while (stack.length) close(stack.pop()!);
  let html = out.join("");
  // Empty formatting left behind by editing.
  for (let i = 0; i < 3; i++) html = html.replace(/<(strong|em|u)><\/\1>|<span style="[^"]*"><\/span>|<a href="[^"]*"><\/a>|<li><\/li>|<ul><\/ul>|<ol><\/ol>|<p>\s*<\/p>/g, "");
  html = html.replace(/(<p>(\s|&nbsp;|<br>)*<\/p>)+$/g, "");
  return html.trim();
}

/** Plain text from cleaned rich text (bullets become "- "). */
export function richToText(html: string): string {
  return html
    .replace(/<(ul|ol)>([\s\S]*?)<\/\1>/g, (_m, kind: string, inner: string) => {
      let n = 0;
      return `\n${inner.replace(/<li>/g, () => (kind === "ol" ? `${++n}. ` : "- "))}\n`;
    })
    .replace(/<\/li>/g, "\n")
    .replace(/<br>/g, "\n")
    .replace(/<\/p>/g, "\n\n")
    .replace(/<a href="([^"]*)">([\s\S]*?)<\/a>/g, (_m, href: string, text: string) => `${text} (${href.replace(/&amp;/g, "&")})`)
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
