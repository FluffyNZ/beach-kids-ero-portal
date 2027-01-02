// node --test tests/calendar-anniversaries.test.cjs
// Calendar milestones, with fictional profiles only.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");

function load(name, mocks = {}) {
  if (name in mocks) return mocks[name];
  if (!name.startsWith("@/")) return require(name);
  const base = __dirname + "/../src/" + name.slice(2);
  const fileName = fs.existsSync(base + ".ts") ? base + ".ts" : base + ".tsx";
  const compilerOptions = { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX };
  const { outputText } = ts.transpileModule(fs.readFileSync(fileName, "utf8"), { compilerOptions, fileName });
  const exports = (mocks[name] = {});
  require("node:vm").compileFunction(outputText, ["require", "exports"])((id) => load(id, mocks), exports);
  return exports;
}

const { anniversariesIn, monthGrid } = load("@/lib/calendar/dates");
const { staffWorkAnniversaries } = load("@/lib/calendar/work-anniversaries");
const { groupOf, CATEGORY_LABEL } = load("@/lib/calendar/categories");
const { sortForDay } = load("@/components/calendar/calendar-item-ui");

const person = { id: "s1", full_name: "  Example Tester ", status: "active", start_date: "2026-01-03", end_date: null };
const january = (...people) => staffWorkAnniversaries(people, "2027-01-01", "2027-02-01");

test("birthdays and service dates use the exact calendar day and an exclusive end", () => {
  assert.deepEqual(anniversariesIn("2010-12-31", "2026-12-31", "2027-01-28"), ["2026-12-31"]);
  assert.deepEqual(anniversariesIn("2010-01-28", "2026-12-31", "2027-01-28"), []);
  assert.deepEqual(anniversariesIn("2020-02-29", "2027-02-01", "2028-03-01"), ["2028-02-29"]);
  assert.deepEqual(anniversariesIn("2023-02-29", "2028-02-01", "2028-03-01"), []);
});

test("first anniversary is an all-day read-only item with a link to employment details", () => {
  const [item] = january({ ...person, date_of_birth: "1990-02-01", notes: "Private test note" });
  assert.equal(item.title, "Example Tester's work anniversary");
  assert.equal(item.detail, "1 year at Beach Kids");
  assert.equal(item.startDate, "2027-01-03");
  assert.equal(item.endDate, item.startDate);
  assert.equal(item.allDay, true);
  assert.equal(item.sourceHref, "/staff/s1?tab=employment");
  assert.equal(item.editable, null);
  assert.equal(item.marketingIdeaKey, null);
  assert.doesNotMatch(JSON.stringify(item), /1990-02-01|2026-01-03|Private test note/);
});

test("skip inactive, missing or invalid dates, new starters and dates after employment", () => {
  const rows = [
    { status: "inactive" }, { start_date: null }, { start_date: "invalid" },
    { start_date: "2027-01-03" }, { start_date: "2028-01-03" }, { end_date: "2027-01-02" },
  ].map((change) => ({ ...person, ...change }));
  assert.deepEqual(january(...rows), []);
  assert.equal(january({ ...person, end_date: "2027-01-03" }).length, 1);
});

test("one item per profile and year even for identical names, with changes reflected on reload", () => {
  const grid = monthGrid("2027-01");
  const people = [person, { ...person, id: "s2", start_date: "2023-01-03" }];
  const month = staffWorkAnniversaries(people, grid.start, grid.end);
  assert.deepEqual(month, january(...people));
  assert.equal(new Set(month.map((i) => i.key)).size, 2);
  assert.equal(month[1].detail, "4 years at Beach Kids");
  const changed = january({ ...person, start_date: "2024-01-12" });
  assert.deepEqual(changed.map((i) => i.startDate), ["2027-01-12"]);
  const later = staffWorkAnniversaries([person], "2027-12-20", "2028-01-17");
  assert.equal(later[0].detail, "2 years at Beach Kids");
  assert.notEqual(later[0].key, month[0].key);
});

test("birthdays and work anniversaries can coincide and be filtered independently", () => {
  const [item] = january(person);
  const birthday = { ...item, key: "bs:s1:2027-01-03", category: "birthday" };
  assert.equal(CATEGORY_LABEL[item.category], "Work anniversary");
  assert.equal(groupOf(item.category), "anniversaries");
  assert.equal(groupOf(birthday.category), "birthdays");
  assert.notEqual(item.key, birthday.key);
  assert.deepEqual(sortForDay([item, birthday]), [birthday, item]);
});
