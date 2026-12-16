// node --test tests/planned-absence-actions.test.cjs
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");

// Only the session, DB reads/writes and Next cache are simulated.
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

const dbMocks = { "server-only": {}, "@/lib/supabase/server": {}, "@/lib/data/children": {}, "@/lib/data/profiles": {}, "@/lib/data/fee-agreements": {} };
const { absenceId, readAbsenceNote, readWeekAbsences } = load("@/lib/data/absence-records", dbMocks);
const { buildAbsenceWeek } = load("@/lib/data/planned-absences", dbMocks);
const { agreementFromRow, emptyPerDay } = load("@/lib/fees/agreement", dbMocks);
const id = (i) => "00000000-0000-4000-8000-" + String(i).padStart(12, "0");
const [mon, tue, wed, thu, fri] = ["2030-03-04", "2030-03-05", "2030-03-06", "2030-03-07", "2030-03-08"];
const children = [1, 2].map((n) => ({
  id: id(n), full_name: "Example " + n, room_id: id(8), room_name: "Example room", room_color: null,
  status: "active", bill_payer_id: id(10 + n), start_date: null, leaving_date: null,
}));
const base = { start: "08:30", end: "15:00" };
const centre = {
  wed: { state: "closed", reason: "Closed" },
  thu: { state: "reduced", reason: "Short day", closed: [{ from: "12:00", to: "24:00" }] },
};
const existing = { childId: id(2), id: absenceId(id(2), tue, 0), start: tue, end: tue, charge: "waive", reason: "holiday", cancelled: false, note: "Example" };
const fixed = agreementFromRow({ fee_type: "fixed", fixed_weekly_fee: 120 });
const hourly = agreementFromRow({ hourly_rate: 10 });
function fixture({ firstDay = null, confirmed = null } = {}) {
  const settings = { standard_hourly_rate: 10, sibling_discount_percent: 0.1, ece_daily_max_hours: 6, ece_weekly_max_hours: 20 };
  const kids = children.map((c, i) => i === 1 ? { ...c, start_date: firstDay } : c);
  const byChild = new Map(kids.map((c, i) => [c.id, {
    booking: { tbc: false, times: { ...emptyPerDay(base), fri: { start: null, end: null } } },
    agreement: i === 0 ? fixed : hourly,
    ctx: {
      weekStart: mon, centre, settings, ageMonthsAtWeek: 26, startsOn: c.start_date, turnsThreeOn: null,
      actualHours: i === 1 ? confirmed : null, siblingDiscountEligible: false, winzWeekly: null, waiver: null,
    },
  }]));
  const inputs = { weekStart: mon, settings, centre, byChild, agreementsReady: true, closuresComplete: true, plannerDataComplete: true, hasAnyHoursEntered: !!confirmed };
  return { kids, inputs };
}
function plan({ today = mon, records = [], families = [], billed = [], ...options } = {}) {
  const { kids, inputs } = fixture(options);
  return buildAbsenceWeek(kids, inputs, records, new Set(families), new Set(billed), today);
}
const row = (week, n) => week.rows.find((r) => r.childId === id(n));
const cell = (week, n, date) => row(week, n).cells.find((d) => d.date === date);

test("week grid uses actual open hours, prevents picking before the start date and previews fixed fee waivers", () => {
  const week = plan({ firstDay: tue });
  assert.deepEqual(week.dates.map((d) => d.date), [mon, tue, wed, thu, fri]);
  assert.ok(cell(week, 2, mon).blocked);
  assert.equal(cell(week, 2, tue).blocked, null);
  assert.ok(cell(week, 1, wed).blocked);
  assert.equal(cell(week, 1, thu).hours, 3.5);
  assert.ok(cell(week, 1, fri).blocked);
  assert.equal(row(week, 1).fixedWaiverAmounts[1], 40);
  assert.equal(row(week, 1).fixedWaiverAmounts[3], 120);
});

test("existing dates appear once, with legacy ranges and cancelled entries handled separately", () => {
  const legacy = { ...existing, id: id(45), start: wed, end: thu, charge: null };
  const cancelled = { ...existing, id: id(46), start: mon, end: mon, cancelled: true };
  const week = plan({ records: [legacy, existing, cancelled] });
  assert.equal(cell(week, 2, mon).existing, null);
  assert.equal(cell(week, 2, tue).existing.charge, "waive");
  assert.equal(cell(week, 2, tue).canCancel, true);
  assert.equal(cell(week, 2, thu).existing.id, legacy.id);
  assert.equal(cell(week, 2, thu).canCancel, false);
  assert.equal(cell(week, 1, tue).existing, null);
});

test("planner locks invoices by payer and child, and refuses to offer dates if checks fail", async () => {
  const { kids, inputs } = fixture();
  const invoices = {
    data: [{ bill_payer_id: id(11), invoice_line_items: [{ child_id: id(2) }] }],
    select() { return this; }, eq() { return this; }, neq() { return this; },
  };
  const absences = { ok: true, records: [], charges: new Map() };
  const { loadAbsencePlanner } = load("@/lib/data/planned-absences", {
    "server-only": {}, "@/lib/utils": { ...dbMocks["@/lib/utils"], nzTodayDateString: () => mon },
    "@/lib/supabase/server": { createClient: () => ({ from: () => invoices }) },
    "@/lib/data/children": { getChildrenList: async () => kids },
    "@/lib/data/profiles": { getCurrentProfile: async () => ({ id: id(99), role: "admin" }) },
    "@/lib/data/fee-agreements": { loadFeeInputs: async () => inputs },
    "@/lib/data/absence-records": { readWeekAbsences: async () => absences },
  });
  const { week } = await loadAbsencePlanner(mon);
  for (const n of [1, 2]) assert.match(cell(week, n, tue).blocked, /invoice/i);
  for (const [target, key, bad] of [[inputs, "closuresComplete", false], [inputs, "plannerDataComplete", false], [absences, "ok", false], [invoices, "error", { message: "Read error" }]]) {
    const before = target[key];
    target[key] = bad;
    await assert.rejects(() => loadAbsencePlanner(mon));
    target[key] = before;
  }
});

function actions({ week = plan(), role = "admin", readFailure = false, insertError = null, cancelledCounts = new Map() } = {}) {
  const writes = [], refreshed = [], reads = [];
  const profile = role ? { role, id: id(99) } : null;
  const db = {
    from(table) {
      assert.equal(table, "child_time_away");
      return {
        async insert(rows) { writes.push(rows); return { error: insertError }; },
        update(patch) {
          const where = {};
          return {
            eq(k, v) { where[k] = v; return this; },
            is(k, v) { where[k] = v; return this; },
            async select() { writes.push({ patch, where }); return { data: [{ id: where.id }] }; },
          };
        },
      };
    },
  };
  const api = load("@/lib/actions/planned-absences", {
    ...dbMocks, "next/cache": { revalidatePath: (path) => refreshed.push(path) },
    "@/lib/data/profiles": { getCurrentProfile: async () => profile },
    "@/lib/supabase/server": { createClient: () => db },
    "@/lib/data/planned-absences": {
      async loadAbsencePlanner(date) {
        reads.push(date);
        if (readFailure) throw new Error("Planner unavailable");
        return { week, cancelledCounts };
      },
    },
  });
  return { ...api, writes, refreshed, reads };
}
const first = { childId: id(1), date: tue, charge: "charge" };
const second = { childId: id(2), date: tue, charge: "waive" };
const request = { weekStart: mon, entries: [first, second, { ...second, date: thu }], reason: "holiday", note: "Example" };

test("saves only the ticked child/dates in one insert and refreshes attendance and fees", async () => {
  const a = actions();
  const result = await a.savePlannedAbsences(request);
  assert.deepEqual(result, { ok: true, count: 3 });
  assert.deepEqual(a.reads, [mon]);
  assert.equal(a.writes.length, 1);
  const rows = a.writes[0];
  assert.deepEqual(rows.map((r) => [r.child_id, r.start_date, r.end_date]).sort(), request.entries.map((e) => [e.childId, e.date, e.date]).sort());
  assert.ok(rows.every((r) => r.created_by === id(99) && r.reason === "holiday"));
  for (const e of request.entries) {
    const stored = rows.find((r) => r.child_id === e.childId && r.start_date === e.date);
    assert.equal(stored.id, absenceId(e.childId, e.date, 0));
    assert.deepEqual(readAbsenceNote(stored.id, stored.note), { charge: e.charge, note: request.note });
  }
  assert.ok(a.refreshed.includes("/children/hours"));
  assert.ok(a.refreshed.includes("/finances/fees"));
});

test("a cancelled day can be rebooked with a fresh key, but opposing fee choices cannot create two active rows", async () => {
  const save = async (charge, generation) => {
    const a = actions({ cancelledCounts: new Map([[first.childId + ":" + first.date, generation]]) });
    assert.ok((await a.savePlannedAbsences({ ...request, entries: [{ ...first, charge }] })).ok);
    return a.writes[0][0].id;
  };
  const key = await save("charge", 0);
  assert.equal(await save("waive", 0), key);
  assert.notEqual(await save("charge", 1), key);
});

test("cancellation only touches one active record for the intended child and date; stale changes are rejected", async () => {
  const selection = { weekStart: mon, childId: id(2), id: existing.id, date: tue };
  const week = plan({ records: [existing] });
  const a = actions({ week });
  assert.ok((await a.cancelPlannedAbsence(selection)).ok);
  assert.equal(a.writes.length, 1);
  assert.deepEqual(a.writes[0].where, {
    id: existing.id, child_id: id(2), start_date: tue, end_date: tue, cancelled_at: null,
  });
  assert.equal(a.writes[0].patch.cancelled_by, id(99));
  assert.ok(a.writes[0].patch.cancelled_at);
  for (const [options, changes] of [
    [{ week }, { id: id(100) }],
    [{ week }, { childId: id(1) }],
    [{ week, role: "kaiako" }, {}],
    [{ week: plan({ records: [existing], families: [id(12)] }) }, {}],
    [{ week: plan({ records: [{ ...existing, cancelled: true }] }) }, {}],
  ]) {
    const b = actions(options);
    assert.equal((await b.cancelPlannedAbsence({ ...selection, ...changes })).ok, false);
    assert.equal(b.writes.length, 0);
  }
});

test("the weekly fee loader ignores cancelled days and legacy notes, and rejects ambiguous fee instructions", async () => {
  const a = actions();
  assert.ok((await a.savePlannedAbsences(request)).ok);
  const [one, two, three] = a.writes[0].slice().sort((a, b) => a.child_id.localeCompare(b.child_id) || a.start_date.localeCompare(b.start_date));
  const legacy = { ...one, id: id(70), start_date: mon, end_date: mon };
  const cancelled = { ...three, cancelled_at: "2030-03-04T01:00:00Z" };
  const read = (data) => {
    const query = { data, select() { return this; }, in() { return this; }, lte() { return this; }, gte() { return this; } };
    return readWeekAbsences({ from: () => query }, mon, children.map((c) => c.id), true);
  };
  const week = await read([legacy, one, two, cancelled]);
  assert.ok(week.ok);
  assert.deepEqual(week.charges.get(id(1)), { tue: "charge" });
  assert.deepEqual(week.charges.get(id(2)), { tue: "waive" });
  assert.equal(week.records.find((r) => r.id === legacy.id).note, legacy.note);
  assert.equal((await read([one, { ...one, id: absenceId(id(1), tue, 1) }])).ok, false);
  assert.equal((await read([{ ...two, note: null }])).ok, false);
});

test("one bad or stale selection prevents the entire batch, including valid siblings", async () => {
  const confirmed = { mon_hours: 0, tue_hours: 2, wed_hours: 0, thu_hours: 0, fri_hours: 0 };
  for (const [name, options, entry] of [
    ["passed", { today: tue }, { ...second, date: mon }],
    ["already away", { records: [existing] }, second],
    ["invoiced family", { families: [id(12)] }, second],
    ["invoiced child", { billed: [id(2)] }, second],
    ["attendance confirmed", { confirmed }, second],
    ["confirmed zero hours", { confirmed: { ...confirmed, tue_hours: 0 } }, second],
    ["not yet enrolled", { firstDay: thu }, second],
    ["closed", {}, { ...second, date: wed }],
    ["unbooked", {}, { ...second, date: fri }],
    ["outside week", {}, { ...second, date: "2030-03-11" }],
    ["unknown child", {}, { ...second, childId: id(33) }],
    ["duplicate choice", {}, { ...first, charge: "waive" }],
    ["bad fee choice", {}, { ...second, charge: "free" }],
  ]) {
    const a = actions({ week: plan(options) });
    const result = await a.savePlannedAbsences({ ...request, entries: [first, entry] });
    assert.equal(result.ok, false, name);
    assert.ok(result.error, name);
    assert.equal(a.writes.length, 0, name);
  }
});

test("staff without fee access cannot save, and failed reads or writes never report success", async () => {
  for (const options of [{ role: null }, { role: "kaiako" }, { role: "manager" }, { readFailure: true }, { insertError: { code: "23505", message: "Duplicate" } }]) {
    const a = actions(options);
    const result = await a.savePlannedAbsences(request);
    assert.equal(result.ok, false);
    assert.ok(result.error);
    assert.equal(a.writes.length, options.insertError ? 1 : 0);
    assert.equal(a.refreshed.length, 0);
  }
});
