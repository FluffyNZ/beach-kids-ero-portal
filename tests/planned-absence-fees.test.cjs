// node --test tests/planned-absence-fees.test.cjs
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");

// Transpile the real fee and attendance modules, substituting only DB reads.
function load(name, mocks = {}) {
  if (name in mocks) return mocks[name];
  if (!name.startsWith("@/")) return require(name);
  const fileName = __dirname + "/../src/" + name.slice(2) + ".ts";
  const compilerOptions = { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 };
  const { outputText } = ts.transpileModule(fs.readFileSync(fileName, "utf8"), { compilerOptions, fileName });
  const exports = (mocks[name] = {});
  require("node:vm").compileFunction(outputText, ["require", "exports"])((id) => load(id, mocks), exports);
  return exports;
}

const { calculateFee, agreementFromRow, emptyPerDay } = load("@/lib/fees/agreement");
const session = { start: "08:00", end: "16:00" };
const booking = { tbc: false, times: { ...emptyPerDay(session), fri: { start: null, end: null } } };
const hourly = agreementFromRow({ hourly_rate: 10 });
const zero = { mon_hours: 0, tue_hours: 0, wed_hours: 0, thu_hours: 0, fri_hours: 0 };
const closed = { state: "closed", reason: "Closed" };
const reduced = { state: "reduced", reason: "Early close", closed: [{ from: "12:00", to: "24:00" }] };
const ctx = {
  weekStart: "2030-03-04", settings: { sibling_discount_percent: 0.1, ece_daily_max_hours: 6, ece_weekly_max_hours: 20 },
  centre: {}, actualHours: null, siblingDiscountEligible: false, winzWeekly: null, ageMonthsAtWeek: 22,
  turnsThreeOn: null, waiver: null, absenceCharges: { mon: "charge", tue: "waive" },
};

test("a charged absence never becomes attendance; invoice discounts, WINZ and fee hours survive confirmed zeros", async () => {
  for (const actualHours of [null, zero]) {
    const input = {
      agreement: hourly, booking,
      ctx: { ...ctx, actualHours, centre: { wed: closed, thu: closed }, siblingDiscountEligible: true, winzWeekly: 20 },
    };
    const { getWeeklyFeesSummary, feeLineDetail } = load("@/lib/data/fees", {
      "server-only": {}, "@/lib/supabase/server": {},
      "@/lib/data/children": { getChildrenList: async () => [{ id: "fictional" }] },
      "@/lib/data/fee-agreements": { loadFeeInputs: async () => ({ byChild: new Map([["fictional", input]]) }) },
    });
    const row = (await getWeeklyFeesSummary(ctx.weekStart)).children[0];
    assert.deepEqual(row.hours, zero);
    assert.equal(row.weekly_hours, 0);
    assert.equal(row.fee_total, 72);
    assert.equal(row.parent_pays, 52);
    assert.equal(feeLineDetail(row).charged_hours, 8);
    assert.equal(row.is_estimated, !actualHours);
  }
});

test("ECE offsets use only the booked overlap on a short day and never shift from a waived day", () => {
  const agreement = agreementFromRow({
    hourly_rate: 10, ece_status: "confirmed_allocation", ece_reference: "example",
    here_mon: 4, funded_from_mon: "10:00", funded_to_mon: "14:00", here_tue: 6,
  });
  const week = { ...ctx, ageMonthsAtWeek: 48, actualHours: zero, centre: { mon: reduced } };
  const result = calculateFee(agreement, booking, week, "week");
  assert.equal(result.countedHours, 4);
  assert.equal(result.fundedHours, 2);
  assert.equal(result.feeTotal, 20);
  assert.equal(result.days[1].allocatedHere, 6);
  assert.equal(result.days[1].fundedHours, 0);
  assert.match(result.differences.join(" "), /Monday: Planned absence.*Reduced hours.*Tuesday: Planned absence.*no charge/);
  assert.equal(calculateFee(agreement, booking, week, "usual").feeTotal, 220);
});

test("positive attendance overrides both options, including an exact match to booked hours", () => {
  const actualHours = { ...zero, mon_hours: 3, tue_hours: 8 };
  const result = calculateFee(hourly, booking, { ...ctx, actualHours }, "week");
  assert.equal(result.feeTotal, 110);
  assert.equal(result.differences.filter((s) => s.includes("overrides the planned absence")).length, 2);
});

test("no extra charge for dates before enrolment, on closures, or without a booking", () => {
  const result = calculateFee(hourly, booking, {
    ...ctx, startsOn: "2030-03-05", actualHours: zero, centre: { tue: closed },
    absenceCharges: { mon: "charge", tue: "charge", fri: "charge" },
  }, "week");
  assert.equal(result.feeTotal, 0);
});

test("fixed fee waives only open booked days, after discount and before weekly waiver and WINZ", () => {
  const fixed = agreementFromRow({ fee_type: "fixed", fixed_weekly_fee: 150, discount_kind: "percent", discount_value: 20, discount_reason: "Example" });
  const week = {
    ...ctx, centre: { mon: reduced, wed: closed }, actualHours: zero,
    absenceCharges: { mon: "charge", tue: "waive", wed: "waive", fri: "waive" },
    waiver: { kind: "amount", amount: 5, reason: "Example" }, winzWeekly: 20,
  };
  const result = calculateFee(fixed, booking, week, "week");
  assert.equal(result.fixedAbsenceDiscount, 40);
  assert.equal(result.feeTotal, 75);
  assert.equal(result.parentPays, 55);
  assert.equal(calculateFee(fixed, booking, { ...week, actualHours: { ...zero, tue_hours: 2 } }, "week").feeTotal, 115);
  assert.equal(calculateFee(fixed, booking, { ...week, startsOn: "2030-03-05" }, "week").feeTotal, 55);
  assert.equal(calculateFee(fixed, booking, { ...week, absenceCharges: emptyPerDay("waive") }, "week").feeTotal, 0);
  assert.equal(calculateFee(fixed, booking, week, "usual").feeTotal, 120);
});

test("failed absence lookup holds billing without changing usual fees or assuming normal attendance", () => {
  const unavailable = { ...ctx, absenceCharges: undefined, absenceChargesUnavailable: true };
  const result = calculateFee(hourly, booking, unavailable, "week");
  assert.equal(result.status, "needs_checking");
  assert.equal(result.feeTotal, null);
  assert.match(result.problems.join(" "), /Planned absences/);
  assert.equal(calculateFee(hourly, booking, unavailable, "usual").feeTotal, 320);
  assert.equal(calculateFee(hourly, booking, { ...ctx, absenceCharges: undefined, actualHours: zero }, "week").feeTotal, 0);
});
