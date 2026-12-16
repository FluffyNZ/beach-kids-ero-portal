// The morning email: Home's Today and Needs you, sent at 7am on weekdays to
// the management logins that turned it on in Settings. Pure: it only turns
// what Home already worked out into an email. It never includes pay parity
// or payroll details (the sender reads Needs you without them), photos, or
// anything Home doesn't already show to the same person.

import { BRAND, FONT_STACK, button, esc, para, plainText, renderEmailDocument, row, sectionHead, small, spacer, tb, type EmailDocument } from "@/lib/email/brand";
import { timeLabel } from "@/lib/calendar/dates";
import type { AttentionItem, TodayOverview } from "@/lib/data/home-dashboard";
import type { NeedsYou } from "@/lib/data/home-desk";

/** Needs you lines shown in the email; the rest are counted with a link to Home. */
export const MORNING_EMAIL_MAX_ITEMS = 12;
/** The hour (NZ time) the morning email goes out, Monday to Friday. */
export const MORNING_EMAIL_HOUR = 7;

export type MorningOverview = Pick<
  TodayOverview,
  "today" | "closedReason" | "childrenExpected" | "rosterEntered" | "rosterFailed" | "staffRosteredToday" | "roomsOperating" | "roomsTotal" | "away" | "shortNow" | "dailyChecks"
>;

export type MorningEmailInput = {
  firstName: string | null;
  overview: MorningOverview;
  needsYou: NeedsYou;
  /** e.g. https://www.earlydesk.nz — links in the email go to Earlydesk pages. */
  appUrl: string;
  /** A test copy: "[Test]" on the subject and a line saying so. */
  test?: boolean;
  assetBase?: string | null;
};

export type MorningEmail = { subject: string; html: string; text: string };

const F = `font-family:${FONT_STACK};`;

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "Tuesday 15 December" (built by hand: Intl's en-NZ adds a comma in some runtimes). */
export function morningDateLabel(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return `${WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${d} ${MONTHS[m - 1]}`;
}

/** True on a weekday at the sending hour, NZ time. */
export function isMorningEmailTime(nz: { date: string; time: string }): boolean {
  const [y, m, d] = nz.date.split("-").map(Number);
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const hour = Number(nz.time.slice(0, 2));
  return weekday >= 1 && weekday <= 5 && hour === MORNING_EMAIL_HOUR;
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

function list(words: string[]): string {
  if (words.length <= 1) return words.join("");
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

/** Today in a few short lines (the same facts as Home's Today card). */
export function todayLines(o: MorningOverview): string[] {
  if (o.closedReason) return [`Closed today: ${o.closedReason}.`];
  const lines: string[] = [];
  const kids = o.childrenExpected === null ? "Bookings couldn't be read" : `${plural(o.childrenExpected, "child", "children")} booked`;
  const staff = o.rosterFailed ? "the roster couldn't be read" : o.rosterEntered ? `${plural(o.staffRosteredToday, "adult", "adults")} rostered` : "no roster entered for this week";
  lines.push(`${kids} · ${staff} · ${o.roomsOperating} of ${plural(o.roomsTotal, "room", "rooms")} open`);
  if (o.shortNow) {
    const times = o.shortNow.times.map(timeLabel);
    lines.push(`On bookings, the centre is ${plural(o.shortNow.short, "adult", "adults")} short at ${list(times)} (${o.shortNow.needed} needed, ${o.shortNow.rostered} rostered).`);
  }
  if (o.away === null) lines.push("Leave couldn't be read.");
  else if (o.away.length > 0)
    lines.push(
      `Away: ${o.away
        .map((a) => `${a.name}${a.partDay ? " (part of the day)" : ""}${a.coveredBy ? `, covered by ${a.coveredBy}` : ""}`)
        .join("; ")}.`,
    );
  return lines;
}

function abs(appUrl: string, href: string): string {
  if (/^https?:\/\//i.test(href)) return href;
  return `${appUrl.replace(/\/$/, "")}${href.startsWith("/") ? "" : "/"}${href}`;
}

const URGENCY_WORD: Record<AttentionItem["urgency"], string> = { high: "Urgent", medium: "Soon", low: "When you can" };

function itemRow(item: AttentionItem, appUrl: string): string {
  const meta = [item.context, item.when].filter(Boolean).join(" · ");
  const dot = item.urgency === "high" ? BRAND.charcoal : BRAND.muted;
  return row(
    `${tb()}<tr><td valign="top" width="14" style="width:14px;padding-top:9px;"><div style="width:8px;height:8px;border-radius:4px;background:${dot};font-size:1px;line-height:1px;">&nbsp;</div></td><td valign="top">` +
      `<a href="${esc(abs(appUrl, item.href))}" style="${F}font-size:16px;line-height:24px;font-weight:bold;color:${BRAND.charcoal};text-decoration:none;">${esc(item.title)}</a>` +
      `<p style="margin:2px 0 0;${F}font-size:14px;line-height:21px;color:${BRAND.muted};">${esc([item.category, URGENCY_WORD[item.urgency], meta].filter(Boolean).join(" · "))}</p>` +
      `</td></tr></table>`,
    `padding:10px 0;border-bottom:1px solid ${BRAND.line};`,
  );
}

export function buildMorningEmail(input: MorningEmailInput): MorningEmail {
  const { overview, needsYou, appUrl } = input;
  const date = morningDateLabel(overview.today);
  const items = needsYou.items;
  const shown = items.slice(0, MORNING_EMAIL_MAX_ITEMS);
  const more = items.length - shown.length;
  const urgent = items.filter((i) => i.urgency === "high").length;
  const needsWords = items.length === 0 ? "nothing needs you" : `${plural(items.length, "thing needs", "things need")} you${urgent > 0 ? ` (${urgent} urgent)` : ""}`;
  const subject = `${input.test ? "[Test] " : ""}Home for ${date}: ${needsWords}`;
  const homeUrl = abs(appUrl, "/dashboard");
  const today = todayLines(overview);
  const clearLine = needsYou.clear.length ? `Everything else is up to date: ${list(needsYou.clear)}.` : null;
  const failedLine = needsYou.failed.length ? `Couldn't check just now: ${list(needsYou.failed)}. Open Home to see these.` : null;

  const body = [
    input.test ? row(para("This is a test copy, sent only to you. Nothing else was sent.", `font-size:14px;line-height:21px;color:${BRAND.muted};`), "padding:18px 0 0;") : "",
    row(para(`Kia ora${input.firstName ? ` ${esc(input.firstName)}` : ""}, here's Home for ${esc(date)}.`, "font-size:18px;line-height:27px;"), "padding:22px 0 6px;"),
    row(sectionHead("Today"), "padding:14px 0 4px;"),
    ...today.map((l) => row(para(esc(l)), "padding:3px 0;")),
    row(sectionHead("Needs you", items.length ? { pill: String(items.length) } : {}), "padding:22px 0 4px;"),
    items.length === 0 ? row(para("Nothing needs you right now."), "padding:4px 0;") : "",
    ...shown.map((i) => itemRow(i, appUrl)),
    more > 0 ? row(small(`And ${plural(more, "more thing", "more things")} on Home.`), "padding:10px 0 0;") : "",
    clearLine ? row(small(esc(clearLine)), "padding:12px 0 0;") : "",
    failedLine ? row(small(esc(failedLine)), "padding:6px 0 0;") : "",
    button(homeUrl, "Open Home"),
    spacer(18),
    row(small("You get this because the morning email is turned on for you in Earlydesk Settings. Turn it off there at any time."), "padding:0;"),
  ].join("");

  const doc: EmailDocument = { subject, preheader: items.length ? `${needsWords}. ${shown[0].title}` : `Nothing needs you. ${today[0] ?? ""}`, title: "Good morning", meta: [date], body, assetBase: input.assetBase };

  const text = plainText([
    input.test ? "This is a test copy, sent only to you. Nothing else was sent." : null,
    `Kia ora${input.firstName ? ` ${input.firstName}` : ""}, here's Home for ${date}.`,
    `TODAY\n${today.join("\n")}`,
    `NEEDS YOU${items.length ? ` (${items.length})` : ""}\n${
      items.length === 0
        ? "Nothing needs you right now."
        : shown.map((i) => `- ${i.title}\n  ${[i.category, URGENCY_WORD[i.urgency], i.context, i.when].filter(Boolean).join(" · ")}\n  ${abs(appUrl, i.href)}`).join("\n")
    }${more > 0 ? `\nAnd ${plural(more, "more thing", "more things")} on Home.` : ""}`,
    clearLine,
    failedLine,
    `Open Home: ${homeUrl}`,
    "You get this because the morning email is turned on for you in Earlydesk Settings. Turn it off there at any time.",
  ]);
  return { subject, html: renderEmailDocument(doc), text };
}
