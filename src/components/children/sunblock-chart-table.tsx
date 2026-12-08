"use client";

import { WEEKDAYS } from "@/lib/constants";
import { addDays } from "@/lib/utils";
import { parseSunblockDetails } from "@/lib/sunblock-format";
import { openHalves, reducedHoursLabel, type CentreDay } from "@/lib/centre-days";
import type { SunblockChartChild } from "@/lib/data/sunblock-charts";

// One printed room-week sheet, laid out in millimetres so the on-screen
// preview is the printed page: A4 landscape (297 × 210mm) less the 6mm
// @page margin leaves 285 × 198mm; the sheet keeps 1–2mm in hand.
export const SHEET_WIDTH_MM = 284;
export const SHEET_HEIGHT_MM = 196;
const MASTHEAD_MM = 9.5;
const GAP_MM = 1.5;
const HEAD_ROW1_MM = 9.5;
const HEAD_ROW2_MM = 5;
const LEGEND_MM = 8;
const BODY_MM = SHEET_HEIGHT_MM - MASTHEAD_MM - GAP_MM - HEAD_ROW1_MM - HEAD_ROW2_MM - LEGEND_MM; // 162.5

// Columns (mm): 60 + 63.5 + 10 × 16 = 283.5, leaving room for the outer border.
const NAME_COL_MM = 60;
const NOTES_COL_MM = 63.5;
const SESSION_COL_MM = 16;
const CELL_PAD_MM = 3.5; // left + right padding in the text columns

// Text sizes, largest first. A room uses the largest size its children fit
// at; names never go below 10pt. Character widths are set a little wider
// than Inter's (≈ 0.55em semibold, 0.52em regular for names and notes) so
// text never needs more room than it's given.
const PT_MM = 0.3528;
const TIERS = [
  { name: 11, note: 9, minRow: 7.2 },
  { name: 10.5, note: 8.5, minRow: 7 },
  { name: 10, note: 8, minRow: 7 },
  { name: 10, note: 8, minRow: 6.5 },
  { name: 10, note: 8, minRow: 6 },
  { name: 10, note: 8, minRow: 5.5 }, // a very full room: still 10pt names
] as const;
export type SunblockTier = (typeof TIERS)[number];
const MAX_ROW_MM = 12;
const ROW_PAD_MM = 1.2;
const SPARE_ROWS = 3;

const charMm = (pt: number, bold: boolean) => pt * PT_MM * (bold ? 0.62 : 0.56);
const lineMm = (pt: number) => pt * PT_MM * 1.26; // table line-height is 1.25 (notes 1.2)

function lines(text: string, colMm: number, cMm: number) {
  if (!text) return 0;
  const perLine = Math.max(1, Math.floor((colMm - CELL_PAD_MM) / cMm));
  // Word wrap: count a word that won't fit on the current line as starting a new one.
  return text.split("\n").reduce((n, part) => {
    let count = 1;
    let used = 0;
    for (const word of part.split(/\s+/).filter(Boolean)) {
      const len = word.length;
      if (used === 0) used = len;
      else if (used + 1 + len <= perLine) used += 1 + len;
      else {
        count++;
        used = len;
      }
      while (used > perLine) {
        count++;
        used -= perLine;
      }
    }
    return n + count;
  }, 0);
}

function bookingNote(child: SunblockChartChild) {
  if (child.bookingStatus === "missing") return "No booking on file";
  if (child.bookingStatus === "tbc") return "Booking to be confirmed";
  return "";
}

function specialText(child: SunblockChartChild) {
  if (!child.uses_own_sunblock) return "";
  const { product, instructions } = parseSunblockDetails(child.sunblock_instructions);
  if (!product && !instructions) return "Own sunblock — details not recorded";
  return product && instructions ? `${product}. ${instructions}` : product || instructions;
}

/** Minimum height each child's row needs for its name and instructions. */
function neededMm(child: SunblockChartChild, tier: SunblockTier) {
  const name = (child.uses_own_sunblock ? "★ " : "") + child.full_name;
  const nameH = lines(name, NAME_COL_MM, charMm(tier.name, true)) * lineMm(tier.name);
  const noteText = [bookingNote(child), specialText(child)].filter(Boolean).join("\n");
  const noteH = lines(noteText, NOTES_COL_MM, charMm(tier.note, false)) * lineMm(tier.note);
  return Math.max(nameH, noteH) + ROW_PAD_MM;
}

/** Shares the body height between the children's rows and the spare rows,
 * using the largest text that fits. Fewer spare rows are used only if a
 * room is too full for three at the smallest text. */
export function layoutRows(children: SunblockChartChild[]) {
  for (let spare = SPARE_ROWS; spare >= 1; spare--) {
    for (const tier of TIERS) {
      if (spare < SPARE_ROWS && tier !== TIERS[TIERS.length - 1]) continue;
      const needs = children.map((c) => neededMm(c, tier));
      for (let h = MAX_ROW_MM; h >= tier.minRow - 1e-9; h -= 0.1) {
        const heights = needs.map((n) => Math.max(h, n));
        const total = heights.reduce((a, b) => a + b, 0) + spare * h;
        if (total <= BODY_MM) return { tier, heights, spareHeight: h, spare, fits: true };
      }
    }
  }
  const tier = TIERS[TIERS.length - 1];
  return {
    tier,
    heights: children.map((c) => Math.max(tier.minRow, neededMm(c, tier))),
    spareHeight: tier.minRow,
    spare: 1,
    fits: false,
  };
}

const dayFmt = new Intl.DateTimeFormat("en-NZ", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

function utc(date: string) {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

const fmtDay = (date: string) => dayFmt.format(utc(date)).replace(",", "");

/** e.g. "Mon 16 Nov – Fri 20 Nov 2026" */
export function formatWeekRange(weekStartDate: string) {
  const end = addDays(weekStartDate, 4);
  const startYear = weekStartDate.slice(0, 4);
  const endYear = end.slice(0, 4);
  return `${fmtDay(weekStartDate)}${startYear !== endYear ? ` ${startYear}` : ""} – ${fmtDay(end)} ${endYear}`;
}

// Three visibly different "don't write here" fills, so staff can tell them
// apart at a glance — and a plain white box only ever means "fill this in".
const exact = "[print-color-adjust:exact] [-webkit-print-color-adjust:exact]";
const border = "border border-black/70";
/** Not booked: flat grey with a dash. */
const notBookedFill = `bg-[#e6e6e6] ${exact}`;
/** Centre closed: bold diagonal stripes. */
const closedFill = `${exact} [background-image:repeating-linear-gradient(135deg,#bdbdbd_0,#bdbdbd_1.4mm,#ffffff_1.4mm,#ffffff_2.8mm)]`;
/** Centre open fewer hours — this part of the session is outside opening hours: dots. */
const shutFill = `${exact} [background-image:radial-gradient(#8a8a8a_0.35mm,transparent_0.45mm)] [background-size:1.6mm_1.6mm]`;

type Half = "am" | "pm";
type CellState = "write" | "not-booked" | "shut";

function NotBookedCell({ colSpan, label }: { colSpan?: number; label: string }) {
  return (
    <td colSpan={colSpan} className={`${border} ${notBookedFill} text-center align-middle text-[10pt]`} data-cell="not-booked">
      <span aria-hidden="true">–</span>
      <span className="sr-only">{label}</span>
    </td>
  );
}

function ShutCell({ colSpan, label }: { colSpan?: number; label: string }) {
  return (
    <td colSpan={colSpan} className={`${border} ${shutFill}`} data-cell="shut">
      <span className="sr-only">{label}</span>
    </td>
  );
}

function SpecialDetails({ child }: { child: SunblockChartChild }) {
  if (!child.uses_own_sunblock) return null;
  const { product, instructions } = parseSunblockDetails(child.sunblock_instructions);
  if (!product && !instructions) return <span className="italic">Own sunblock — details not recorded</span>;
  return (
    <>
      {product && <span className="font-bold">{product}</span>}
      {product && instructions && <span>. </span>}
      {instructions && <span className="whitespace-pre-line">{instructions}</span>}
    </>
  );
}

function Swatch({ fill, children }: { fill: string; children?: React.ReactNode }) {
  return (
    <span className={`inline-block h-[3.2mm] w-[6mm] border border-black/70 text-center text-[7pt] leading-[3mm] ${fill}`} style={{ verticalAlign: "-0.6mm" }}>
      {children}
    </span>
  );
}

export type SunblockChartTableProps = {
  room: { id: string; name: string };
  weekStartDate: string;
  children: SunblockChartChild[];
  /** date → how the centre is operating (closed / reduced hours); normal days are absent */
  centreDays: Record<string, CentreDay>;
  /** e.g. "18 Nov 2026" */
  printedOn: string;
  onSelectChild?: (child: SunblockChartChild) => void;
};

/** A printable weekly sunblock chart for one room: children down the left,
 * Monday–Friday across the top with separate AM and PM writing spaces.
 * A white box is a space staff can use. A closed day is one striped column
 * labelled "Centre closed"; a session the child isn't booked for is grey
 * with a dash; on a reduced-hours day, the part of a booked session the
 * centre is shut is dotted. Nothing on this sheet records attendance or an
 * application — it's for staff to fill in by hand. */
export function SunblockChartTable({ room, weekStartDate, children, centreDays, printedOn, onSelectChild }: SunblockChartTableProps) {
  const days = WEEKDAYS.map((d, i) => {
    const date = addDays(weekStartDate, i);
    const centre = centreDays[date];
    return { ...d, date, centre, closed: centre?.state === "closed", centreOpen: openHalves(centre, null) };
  });
  // Consecutive days with the same reason are listed once: "Mon 28 Dec – Fri 1 Jan: Christmas break".
  const noteRuns: Array<{ from: string; to: string; reason: string }> = [];
  days.forEach((d, i) => {
    if (!d.centre) return;
    const last = noteRuns[noteRuns.length - 1];
    if (last && last.reason === d.centre.reason && days[i - 1]?.date === last.to) last.to = d.date;
    else noteRuns.push({ from: d.date, to: d.date, reason: d.centre.reason });
  });
  const layout = layoutRows(children);
  const { tier } = layout;
  const anySpecial = children.some((c) => c.uses_own_sunblock);
  const bodyRows = children.length + layout.spare;

  /** The AM/PM spaces for one child (or a spare row, when `child` is null). */
  const states = (child: SunblockChartChild | null, d: (typeof days)[number]): Record<Half, CellState> => {
    // Spare rows and children without confirmed booked days: every half the centre is open.
    if (!child || child.bookingStatus !== "booked") {
      return { am: d.centreOpen.am ? "write" : "shut", pm: d.centreOpen.pm ? "write" : "shut" };
    }
    if (!child.bookedDays[d.key]) return { am: "not-booked", pm: "not-booked" };
    const booked = child.sessions[d.key];
    const open = openHalves(d.centre, child.times[d.key]);
    const one = (h: Half): CellState => (!booked[h] ? "not-booked" : open[h] ? "write" : "shut");
    return { am: one("am"), pm: one("pm") };
  };

  const dayCells = (child: SunblockChartChild | null, rowIndex: number) =>
    days.map((d) => {
      if (d.closed) {
        // One striped cell runs down the whole column, with no writing spaces.
        if (rowIndex > 0) return null;
        return (
          <td key={d.key} colSpan={2} rowSpan={bodyRows} className={`${border} ${closedFill} p-0 text-center align-middle`} data-cell="closed">
            <span className="inline-block bg-white px-[1mm] py-[2mm] text-[11pt] font-bold uppercase tracking-wide [writing-mode:vertical-rl] rotate-180">
              Centre closed
              {d.centre?.reason && <span className="font-semibold normal-case tracking-normal"> · {d.centre.reason}</span>}
            </span>
          </td>
        );
      }
      const s = states(child, d);
      const name = child ? child.full_name : "Spare row";
      if (s.am === s.pm && s.am !== "write") {
        return s.am === "shut" ? (
          <ShutCell key={d.key} colSpan={2} label={`${name}: centre shut during this session`} />
        ) : (
          <NotBookedCell key={d.key} colSpan={2} label={`${name}: not booked`} />
        );
      }
      return (["am", "pm"] as const).map((h) => {
        const label = `${name}: ${h === "am" ? "morning" : "afternoon"}`;
        if (s[h] === "write") return <td key={`${d.key}-${h}`} className={border} data-cell="write" aria-label={label} />;
        if (s[h] === "shut") return <ShutCell key={`${d.key}-${h}`} label={`${label} — centre shut`} />;
        return <NotBookedCell key={`${d.key}-${h}`} label={`${label} — not booked`} />;
      });
    });

  return (
    <div
      className="flex flex-col bg-white font-sans text-black"
      style={{ width: `${SHEET_WIDTH_MM}mm`, height: `${SHEET_HEIGHT_MM}mm` }}
      data-sheet
      data-room={room.name}
      data-week={weekStartDate}
      data-fits={layout.fits ? "true" : "false"}
      data-name-pt={tier.name}
    >
      {/* Masthead — one line */}
      <div className="flex items-end justify-between gap-6 border-b-2 border-black pb-[1mm]" style={{ height: `${MASTHEAD_MM}mm` }}>
        <p className="min-w-0 truncate leading-none">
          <span className="text-[15pt] font-bold">Sunblock chart · {room.name}</span>
          <span className="ml-[3mm] text-[8.5pt] font-semibold uppercase tracking-wide">Beach Kids Waihi</span>
        </p>
        <div className="shrink-0 text-right leading-tight">
          <p className="text-[11pt] font-semibold">{formatWeekRange(weekStartDate)}</p>
          {noteRuns.length > 0 && (
            <p className="max-w-[150mm] truncate text-[7.5pt]">
              {noteRuns.map((r) => `${r.from === r.to ? fmtDay(r.from) : `${fmtDay(r.from)} – ${fmtDay(r.to)}`}: ${r.reason}`).join(" · ")}
            </p>
          )}
        </div>
      </div>

      {/* Chart */}
      <div style={{ marginTop: `${GAP_MM}mm` }} className="flex-1">
        <table className="w-full table-fixed border-collapse leading-tight" style={{ fontSize: `${tier.name}pt` }}>
          <colgroup>
            <col style={{ width: `${NAME_COL_MM}mm` }} />
            <col style={{ width: `${NOTES_COL_MM}mm` }} />
            {days.flatMap((d) => [
              <col key={`${d.key}-am`} style={{ width: `${SESSION_COL_MM}mm` }} />,
              <col key={`${d.key}-pm`} style={{ width: `${SESSION_COL_MM}mm` }} />,
            ])}
          </colgroup>
          <thead>
            <tr style={{ height: `${HEAD_ROW1_MM}mm` }}>
              <th rowSpan={2} scope="col" className={`${border} px-[1.75mm] text-left align-bottom text-[10pt] font-bold`}>
                Child
              </th>
              <th rowSpan={2} scope="col" className={`${border} px-[1.75mm] text-left align-bottom text-[8.5pt] font-bold leading-tight`}>
                ★ Own/special sunblock — product and instructions
              </th>
              {days.map((d) => (
                <th
                  key={d.key}
                  colSpan={2}
                  rowSpan={d.closed ? 2 : 1}
                  scope="colgroup"
                  className={`${border} px-[0.5mm] text-center align-middle text-[10pt] font-bold leading-tight ${d.closed ? closedFill : ""}`}
                  data-day={d.date}
                  data-day-state={d.centre?.state ?? "open"}
                >
                  <span className={d.closed ? "bg-white px-[0.5mm]" : ""}>{fmtDay(d.date)}</span>
                  {d.centre?.state === "closed" && (
                    <span className="mx-auto block w-fit bg-white px-[0.5mm] text-[7.5pt] font-bold uppercase">Centre closed</span>
                  )}
                  {d.centre?.state === "reduced" && (
                    <span className="mx-auto block w-fit rounded-[0.6mm] border border-black px-[0.75mm] text-[7.5pt] font-bold">
                      {reducedHoursLabel(d.centre)}
                    </span>
                  )}
                </th>
              ))}
            </tr>
            <tr style={{ height: `${HEAD_ROW2_MM}mm` }}>
              {days.flatMap((d) => {
                if (d.closed) return []; // the closed day's heading spans both rows
                return (["am", "pm"] as const).map((h) => (
                  <th
                    key={`${d.key}-${h}`}
                    scope="col"
                    className={`${border} text-center text-[8.5pt] font-semibold ${d.centreOpen[h] ? "" : shutFill}`}
                  >
                    <span className={d.centreOpen[h] ? "" : "bg-white px-[0.5mm]"}>{h.toUpperCase()}</span>
                    {!d.centreOpen[h] && <span className="sr-only"> (centre shut)</span>}
                  </th>
                ));
              })}
            </tr>
          </thead>
          <tbody>
            {children.map((c, i) => (
              <tr key={c.id} style={{ height: `${layout.heights[i].toFixed(2)}mm` }}>
                <th scope="row" className={`${border} px-[1.75mm] py-0 text-left align-middle font-semibold`} data-name>
                  {onSelectChild ? (
                    <button
                      type="button"
                      onClick={() => onSelectChild(c)}
                      className="rounded-sm text-left font-semibold underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal"
                      title="Manage sunblock details"
                    >
                      {c.uses_own_sunblock && <span aria-hidden="true">★ </span>}
                      {c.full_name}
                      {c.uses_own_sunblock && <span className="sr-only"> (own or special sunblock)</span>}
                    </button>
                  ) : (
                    <>
                      {c.uses_own_sunblock && <span aria-hidden="true">★ </span>}
                      {c.full_name}
                    </>
                  )}
                </th>
                <td className={`${border} px-[1.75mm] py-0 align-middle leading-[1.2]`} style={{ fontSize: `${tier.note}pt` }} data-notes>
                  {bookingNote(c) && <span className="block italic">{bookingNote(c)}</span>}
                  <SpecialDetails child={c} />
                </td>
                {dayCells(c, i)}
              </tr>
            ))}
            {Array.from({ length: layout.spare }).map((_, i) => (
              <tr key={`spare-${i}`} style={{ height: `${layout.spareHeight.toFixed(2)}mm` }}>
                <td className={border}>
                  <span className="sr-only">Spare row</span>
                </td>
                <td className={border} />
                {dayCells(null, children.length + i)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Legend — two single lines */}
      <div className="flex flex-col justify-end gap-[0.5mm] whitespace-nowrap leading-tight" style={{ height: `${LEGEND_MM}mm` }} data-legend>
        <p className="text-[8pt]">
          <Swatch fill="bg-white" /> <span className="font-bold">Blank: tick or initial</span> when sunblock is on
          <span className="px-[1.5mm]">·</span>
          <span className="font-bold">A</span> = Absent
          <span className="px-[1.5mm]">·</span>
          <Swatch fill={notBookedFill}>–</Swatch> Not booked
          <span className="px-[1.5mm]">·</span>
          <Swatch fill={closedFill} /> Centre closed
          <span className="px-[1.5mm]">·</span>
          <Swatch fill={shutFill} /> Centre shut (fewer hours)
          <span className="px-[1.5mm]">·</span>
          <span className="font-bold">★</span> Own sunblock{anySpecial ? " — follow the instructions" : ""}
        </p>
        <p className="flex justify-between gap-4 text-[7pt]">
          <span>Booked sessions and opening hours come from Earlydesk; bookings aren&apos;t a record of attendance. Add any other children in the spare rows.</span>
          <span>Printed {printedOn}</span>
        </p>
      </div>
    </div>
  );
}
