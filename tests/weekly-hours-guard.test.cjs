// node --test tests/weekly-hours-guard.test.cjs
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");

function load(name, mocks) {
  if (name in mocks) return mocks[name];
  const fileName = __dirname + "/../src/" + name.slice(2) + ".ts";
  const compilerOptions = { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 };
  const { outputText } = ts.transpileModule(fs.readFileSync(fileName, "utf8"), { compilerOptions, fileName });
  const exports = (mocks[name] = {});
  require("node:vm").compileFunction(outputText, ["require", "exports"])((id) => load(id, mocks), exports);
  return exports;
}

const zero = { mon_hours: 0, tue_hours: 0, wed_hours: 0, thu_hours: 0, fri_hours: 0 };
const monday = { id: "absence", child_id: "b", start_date: "2030-03-04", end_date: "2030-03-04" };

async function attempt({ away = [], saved = [], confirmed = null, awayDays = [], hours = zero }) {
  const writes = [];
  const db = {
    from(table) {
      return {
        select() { return this; }, eq() { return this; }, lte() { return this; }, gte() { return this; },
        maybeSingle() { return { data: { id: "week" } }; },
        in() { return { data: table === "children_away" ? away : saved }; },
        upsert(rows) { writes.push(...rows); return { error: null }; },
      };
    },
  };
  const { saveWeeklyHours } = load("@/lib/actions/fees", {
    "next/cache": { revalidatePath() {} }, "@/lib/supabase/server": { createClient: () => db },
  });
  const { error } = await saveWeeklyHours({
    weekStartDate: "2030-03-04",
    entries: [
      { childId: "a", hours: zero, snapshot: { confirmed: null, awayDays: [] } },
      { childId: "b", hours, snapshot: { confirmed, awayDays } },
    ],
  });
  return { writes, error };
}

test("a changed absence or newly confirmed hours stops the whole batch, including rows before the conflict", async () => {
  for (const state of [
    { away: [monday] },
    { awayDays: ["mon"] },
    { saved: [{ child_id: "b", ...zero }] },
    { confirmed: zero, saved: [{ child_id: "b", ...zero, fri_hours: 4 }] },
    { away: null },
  ]) {
    const { writes, error } = await attempt(state);
    assert.match(error, /No hours were saved/);
    assert.deepEqual(writes, []);
  }
});

test("an unchanged planned absence accepts zero hours and deliberate corrections", async () => {
  for (const mon_hours of [0, 3.5]) {
    const { writes, error } = await attempt({ away: [monday], awayDays: ["mon"], hours: { ...zero, mon_hours } });
    assert.equal(error, null);
    assert.equal(writes.length, 2);
    assert.equal(writes[1].mon_hours, mon_hours);
  }
});
