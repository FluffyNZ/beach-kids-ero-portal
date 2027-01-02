// node --test tests/roster-share.test.cjs
// Share roster (p218). Fictional people only.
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
const S = load("@/lib/roster-share");
const { layoutRoster, PAGE_WIDTH } = load("@/lib/roster-share-image", { "@/lib/roster-share": S });
const { addDays } = load("@/lib/utils");

const ROOMS = [["T", "Tainui", "kelp"], ["P", "Pukewa", "blue"], ["O", "Ohinemuri", "pink"], ["F", "Float", "orange"]].map(([id, name, color]) => ({ id, name, color }));
const MON = "2027-01-04";
const open = { kind: "open", opens: null, closes: null, christmas: false };
const day = (i, mon = MON) => addDays(mon, i);
const shift = (staff_id, i, room, start = "08:30", end = "14:30", x = {}) => ({ staff_id, shift_date: day(i, x.mon), start_time: start + ":00", end_time: end + ":00", room_id: ["float", "admin", "event"].includes(room) ? null : room, role: ["float", "admin", "event"].includes(room) ? room : null, notes: null, ...x });
const leave = (staff_id, leave_type, a, z = a, x = {}) => ({ staff_id, leave_type, status: "approved", start_date: a, end_date: z, start_time: null, end_time: null, ...x });
const build = (x = {}) => S.buildShareRoster({ weekStartDate: MON, roomId: null, centreName: "Example centre", week: null, shifts: [], leave: [], staff: [{ id: "a", full_name: "Ari Test", room_id: "T" }, { id: "b", full_name: "Bea Test", room_id: "P" }], rooms: ROOMS, days: {}, booked: null, ...x });
const code = (d) => (d.length ? d.map((e) => (e.kind === "shift" ? `${S.shareTimes(e.start, e.end)} ${e.label}` : e.kind)).join("+") : "—");
const row = (r, key) => r.people.find((p) => p.key === key)?.days.map(code).join(" | ");
// Roughly DM Sans: wide enough to make the layout work for its living.
const measure = (t, size, weight) => t.length * size * (weight === 700 ? 0.56 : 0.53);

// The two approved examples, as roster records. "S" STAT, "A" AL, "." nothing, otherwise a room and times.
const W1 = { T: "8:30-14:30 T", O: "8:30-14:30 O", P: "8:30-14:30 P", F: "8:30-14:30 float" };
const PAGE1 = { mon: MON, rows: [["Jules Lake", "S T T T T"], ["Zachary Hill", "S O O O F", "Zac"], ["Pia Taylor", "S A A A A"], ["Jules Park", "S P P P P"], ["Emery Carson", "S A A A .", "Em"], ["Kiri Reid", "S F F T T"], ["Luca Bell", ". T T . ."], ["Vivian West", "S A A A A", "Viv"], ["Bo Snow", "S . . F O"], ["Didi Lowe", "A A A A A"]].map(([n, d, p]) => [n, d.split(" ").map((c) => W1[c] ?? c), p]) };
const PAGE2 = { mon: "2027-01-11", rows: [
  ["Jules Lake", "8:00-15:00 T,8:00-14:30 T,8:30-15:00 T,8:30-15:00 T,8:30-15:30 T"], ["Zachary Hill", "8:30-15:30 T,.,8:00-14:30 T,8:00-15:00 T,8:00-14:30 T", "Zac"], ["Pia Taylor", "8:30-14:45 O,8:30-14:45 O,A,A,8:30-14:45 O"],
  ["Jules Park", "8:00-16:00 P,8:30-16:00 P,8:00-16:00 P,8:00-16:00 P,8:00-15:30 P"], ["Emery Carson", ".,8:15-15:00 P,8:15-15:00 P,8:15-15:00 P,8:30-14:45 P", "Em"], ["Kiri Reid", "8:30-16:00 O,8:00-15:00 O,8:15-15:00 O,8:15-16:00 O,8:20-15:30 O"],
  ["Luca Bell", "A,A,A,A,A"], ["Vivian West", "8:45-15:00 float,8:30-15:30 T,.,9:00-14:30 float,8:30-15:00 P", "Viv"], ["Bo Snow", ".,9:00-14:00 float,8:30-16:00 O,8:30-15:00 O,."], ["Didi Lowe", "8:30-14:30 P,8:30-16:00 O,9:00-14:30 float,.,9:00-14:00 float"],
].map(([n, d, p]) => [n, d.split(","), p]) };
function example(page, more = {}) {
  const staff = page.rows.map(([full_name], i) => ({ id: `p${i}`, full_name, room_id: "T" })), shifts = [], leaves = [], corrections = {};
  page.rows.forEach(([, days, name], i) => {
    if (name) corrections[`p${i}`] = name;
    days.forEach((c, d) => {
      const date = day(d, page.mon);
      if (c === "S" || c === "A") leaves.push(leave(`p${i}`, c === "S" ? "stat_taken" : "annual", date));
      else if (c !== ".") { const [t, r] = c.split(" "), [s, e] = t.split("-").map((x) => x.padStart(5, "0")); shifts.push(shift(`p${i}`, d, r, s, e, { mon: page.mon, shift_date: date })); }
    });
  });
  return { roster: build({ weekStartDate: page.mon, staff, shifts, leave: leaves, ...more }), corrections };
}
const tally = (r) => r.people.flatMap((p) => p.days).reduce((n, d) => { const k = d[0]?.kind ?? "dash"; n[k] = (n[k] ?? 0) + 1; return n; }, {});

test("page 1: 10 staff, 50 days, 20 shifts, 16 AL, 8 STAT, 6 dashes", () => {
  const { roster, corrections } = example(PAGE1, { days: { [MON]: { ...open, kind: "holiday" } } });
  assert.deepEqual(tally(roster), { STAT: 8, shift: 20, AL: 16, dash: 6 });
  assert.equal(roster.people.length, 10);
  assert.equal(roster.people.flatMap((p) => p.days).length, 50);
  const sheet = S.rosterSheet(roster, { showCounts: false, corrections });
  const days = Object.fromEntries(sheet.rows.map((r) => [r.name, r.days.map(code).join(" | ")]));
  assert.deepEqual(Object.keys(days).sort(), ["Bo S", "Didi L", "Em", "Jules L", "Jules P", "Kiri R", "Luca B", "Pia T", "Viv", "Zac"]);
  assert.equal(days["Pia T"], "STAT | AL | AL | AL | AL");
  assert.equal(days.Viv, "STAT | AL | AL | AL | AL");
  assert.equal(days.Em, "STAT | AL | AL | AL | —");
  assert.equal(days["Didi L"], "AL | AL | AL | AL | AL");
  assert.equal(days["Luca B"], "— | 8:30–2:30 Tainui | 8:30–2:30 Tainui | — | —");
  assert.equal(days["Kiri R"], "STAT | 8:30–2:30 Float | 8:30–2:30 Float | 8:30–2:30 Tainui | 8:30–2:30 Tainui");
  assert.deepEqual(sheet.notices, [{ when: "Mon 4 Jan", text: "Closed for the public holiday" }]);
  assert.deepEqual(sheet.heads, ["Mon 4", "Tue 5", "Wed 6", "Thu 7", "Fri 8"]);
  assert.equal(sheet.range, "4–8 January 2027");
  assert.equal(sheet.status, "Draft");
  assert.equal(sheet.counts, null);
});

test("page 2: counts, totals, and turning the numbers off leaves every staff entry alone", () => {
  const booked = { rooms: [["T", [6, 7, 6, 6, 5]], ["P", [13, 14, 14, 15, 11]], ["O", [9, 11, 10, 11, 11]], ["F", [0, 0, 0, 0, 0]]].map(([id, days]) => ({ room: ROOMS.find((r) => r.id === id), days })), total: [28, 32, 30, 32, 27] };
  const { roster, corrections } = example(PAGE2, { booked, week: { status: "approved", needs_review: false } });
  assert.deepEqual(tally(roster), { shift: 37, dash: 6, AL: 7 });
  const on = S.rosterSheet(roster, { showCounts: true, corrections }), off = S.rosterSheet(roster, { showCounts: false, corrections });
  assert.deepEqual(on.counts.total, [28, 32, 30, 32, 27]);
  assert.deepEqual(on.counts.rooms.map((r) => r.name), ["Tainui", "Pukewa", "Ohinemuri"]); // no empty Float row
  assert.equal(on.rows.find((r) => r.name === "Luca B").days.map(code).join(), "AL,AL,AL,AL,AL");
  assert.deepEqual(off.rows, on.rows);
  assert.equal(off.counts, null);
  assert.equal(on.status, "Approved");
  const words = (s) => layoutRoster(s, measure).ops.filter((o) => o.t === "text").map((o) => o.text);
  assert.ok(words(on).includes("Whole centre") && words(on).includes("Children"));
  assert.ok(!words(off).some((t) => /Whole centre|Children|^\d+$/.test(t)));
});

test("weeks of only leave appear without any shift or roster week record", () => {
  assert.equal(row(build({ leave: [leave("a", "annual", "2026-12-21", "2027-01-15")] }), "a"), "AL | AL | AL | AL | AL");
  assert.equal(row(build({ leave: [0, 1, 2, 3, 4].map((i) => leave("b", "stat_taken", day(i))) }), "b"), "STAT | STAT | STAT | STAT | STAT");
  const r = build({ leave: [leave("a", "annual", day(4), "2027-02-01")] });
  assert.equal(row(r, "a"), "— | — | — | — | AL");
  assert.equal(r.status, "draft");
});

test("a statutory holiday inside annual leave wins on its day; a closure alone gives nobody STAT", () => {
  const days = { [MON]: { ...open, kind: "holiday" } };
  assert.equal(row(build({ days, leave: [leave("a", "annual", day(0), day(4)), leave("a", "stat_taken", day(0))] }), "a"), "STAT | AL | AL | AL | AL");
  assert.equal(row(build({ days, leave: [leave("a", "annual", day(0), day(4))] }), "a"), "AL | AL | AL | AL | AL");
  assert.equal(row(build({ days, shifts: [shift("a", 1, "T")] }), "a"), "— | 8:30–2:30 Tainui | — | — | —");
});

test("a public holiday worked keeps the work, and is never STAT or AL", () => {
  const r = build({ shifts: [shift("a", 0, "T")], leave: [leave("a", "ph_worked", day(0)), leave("a", "annual", day(0), day(1))] });
  assert.equal(row(r, "a"), "8:30–2:30 Tainui | AL | — | — | —");
  assert.equal(build({ leave: [leave("a", "ph_worked", day(0))] }).people.length, 0);
});

test("only confirmed annual leave and statutory holidays are coded; other absences are a dash", () => {
  for (const status of ["requested", "declined", "cancelled"]) assert.equal(build({ leave: [leave("a", "annual", day(0), day(4), { status })] }).people.length, 0);
  for (const t of ["sick", "unpaid", "unavailable", "day_off", "alt_taken"]) {
    assert.equal(build({ leave: [leave("a", t, day(0), day(4))] }).people.length, 0, t);
    assert.equal(row(build({ shifts: [shift("a", 0, "T")], leave: [leave("a", t, day(1))] }), "a"), "8:30–2:30 Tainui | — | — | — | —", t);
  }
  // Sick during annual leave never shows through.
  assert.equal(row(build({ leave: [leave("a", "sick", day(0)), leave("a", "annual", day(0), day(1))] }), "a"), "AL | AL | — | — | —");
});

test("plain leave shows as Leave, gives way to annual leave and statutory holidays, and never says why", () => {
  const r = build({ leave: [leave("a", "stat_taken", day(0)), leave("a", "other", day(0), day(2), { notes: "PRIVATE" }), leave("a", "annual", day(1))] });
  assert.equal(row(r, "a"), "STAT | AL | LEAVE | — | —");
  assert.ok(!/PRIVATE/.test(JSON.stringify(r)));
  assert.equal(S.entryText(r.people[0].days[2][0]), "Leave");
  assert.ok(layoutRoster(S.rosterSheet(r, { showCounts: false }), measure).ops.some((o) => o.text === "Leave"));
  const part = { start_time: "12:00:00", end_time: "14:30:00" };
  const half = build({ shifts: [shift("a", 1, "T", "08:30", "12:00"), shift("a", 2, "T")], leave: [leave("a", "other", day(1), day(1), part), leave("a", "other", day(2))] });
  assert.equal(row(half, "a"), "— | 8:30–12:00 Tainui+LEAVE | LEAVE+8:30–2:30 Tainui | — | —");
  assert.equal(S.entryText(half.people[0].days[1][1]), "Leave 12:00–2:30");
  assert.match(half.checks[0], /has a shift and leave on Wed 6 Jan/);
  assert.equal(build({ leave: [leave("a", "other", day(0), day(4), { status: "requested" })] }).people.length, 0);
  // Someone with plain leave all week still gets a row, and a worked public holiday isn't leave.
  assert.equal(row(build({ leave: [leave("a", "other", day(0), day(4)), leave("a", "ph_worked", day(0))] }), "a"), "— | LEAVE | LEAVE | LEAVE | LEAVE");
});

test("one row each: changed rooms, split shifts, Float cover, Admin and part-day leave, in time order", () => {
  const r = build({
    shifts: [shift("a", 0, "P", "13:00", "17:00"), shift("a", 0, "T", "08:00", "12:00"), shift("a", 1, "float", "08:30", "14:30", { cover_room_id: "O", cover_start: "12:00:00", cover_end: "13:00:00" }), shift("a", 2, "admin"), shift("a", 3, "event"), shift("a", 4, "T", "08:30", "12:00"), shift("a", 2, "F", "15:00", "16:00")],
    leave: [leave("a", "annual", day(4), day(4), { start_time: "12:00:00", end_time: "14:30:00" })],
  });
  assert.equal(r.people.length, 1);
  assert.equal(row(r, "a"), "8:00–12:00 Tainui+1:00–5:00 Pukewa | 8:30–2:30 Float | 8:30–2:30 Admin+3:00–4:00 Float | 8:30–2:30 Event | 8:30–12:00 Tainui+AL");
  assert.deepEqual(r.people[0].days[1][0].cover, { label: "Ohinemuri", start: "12:00", end: "13:00" });
  assert.deepEqual(r.checks, []);
  const both = build({ shifts: [shift("a", 0, "T")], leave: [leave("a", "annual", day(0))] });
  assert.equal(row(both, "a"), "AL+8:30–2:30 Tainui | — | — | — | —");
  assert.match(both.checks[0], /has a shift and annual leave on Mon 4 Jan/);
});

test("on call: shown with its times, outlined apart from shifts, and never with its note", () => {
  const on = (staff_id, i, start_time = null, end_time = null) => ({ id: `o${staff_id}${i}`, staff_id, on_date: day(i), start_time, end_time, notes: "PRIVATE" });
  const r = build({ staff: [["a", "Ari", "T"], ["b", "Bea", "T"]].map(([id, n, room_id]) => ({ id, full_name: `${n} Test`, room_id })), onCall: [on("a", 0), on("a", 1, "07:30:00", "12:00:00"), on("b", 2, "13:00:00", "17:00:00"), on("b", 3)], shifts: [shift("b", 2, "T", "08:00", "12:00")] });
  assert.equal(row(r, "a"), "on_call | on_call | — | — | —"); // only on call, and still listed
  assert.equal(row(r, "b"), "— | — | 8:00–12:00 Tainui+on_call | on_call | —");
  assert.deepEqual(r.people.map((p) => p.key), ["b", "a"]);
  assert.deepEqual(r.people[1].days.slice(0, 2).map((d) => S.entryText(d[0])), ["On call, all day", "On call, 7:30–12:00"]);
  assert.ok(!/PRIVATE/.test(JSON.stringify(r)));
  // Called in, away for any reason, or closed: not on call, and no reason given.
  assert.equal(row(build({ onCall: [on("a", 0)], shifts: [shift("a", 0, "P")] }), "a"), "8:30–2:30 Pukewa | — | — | — | —");
  assert.equal(row(build({ onCall: [on("a", 0)], leave: [leave("a", "annual", day(0))] }), "a"), "AL | — | — | — | —");
  const sick = build({ onCall: [on("a", 0), on("a", 1)], leave: [leave("a", "sick", day(0))] });
  assert.equal(row(sick, "a"), "— | on_call | — | — | —");
  assert.ok(!/sick/.test(JSON.stringify(sick)));
  assert.equal(build({ onCall: [on("a", 0)], days: { [MON]: { ...open, kind: "holiday" } } }).people.length, 0);
  // One room: nobody is added for it, but it isn't hidden for the people there.
  const tainui = build({ roomId: "T", onCall: [on("a", 0), on("b", 1)], shifts: [shift("b", 0, "T")] });
  assert.deepEqual(tainui.people.map((p) => p.key), ["b"]);
  assert.equal(row(tainui, "b"), "8:30–2:30 Tainui | on_call | — | — | —");
});

test("the roster's order: by the first room they're listed in, then name", () => {
  const staff = [["z", "Zoe Test", "T"], ["a", "Ari Test", "O"], ["m", "Mia Test", null], ["b", "Bea Test", "P"]].map(([id, full_name, room_id]) => ({ id, full_name, room_id }));
  const r = build({ staff, shifts: [shift("z", 0, "T"), shift("a", 0, "O"), shift("m", 0, "float"), shift("m", 1, "P")], leave: [leave("b", "annual", day(0), day(4))] });
  assert.deepEqual(r.people.map((p) => p.key), ["z", "b", "m", "a"]);
});

test("names: first name and last initial, clashes told apart, corrections by person, unknown people kept", () => {
  const P = (...n) => n.map((fullName, i) => ({ key: String(i), fullName }));
  const n = (people, c) => Object.values(S.shareNames(people, c));
  assert.deepEqual(n(P("Jules Lake", "Jules Park", "Pia Taylor")), ["Jules L", "Jules P", "Pia T"]);
  assert.deepEqual(n(P("Jules Lake", "Jade Lake", "Jules Ann van Park")), ["Jules L", "Jade L", "Jules P"]);
  assert.deepEqual(n(P("Jules Lake", "Jules Long", "Pia Taylor")), ["Jules Lake", "Jules Long", "Pia T"]);
  assert.deepEqual(n(P("Jules Lake", "Jules Lake")), ["Jules Lake 1", "Jules Lake 2"]);
  assert.deepEqual(n(P("Vivian West", "Jules Lake", "Jules Park"), { 0: "Viv", 1: "Jules" }), ["Viv", "Jules", "Jules P"]);
  assert.deepEqual(n(P("Māia ōtene", "Cher", null, null)), ["Māia Ō", "Cher", "Staff member 1", "Staff member 2"]);
  // Saved roster names: used exactly as saved, told apart when they clash, and a typed correction still wins.
  const saved = [["0", "Zachary Hill", "Zac"], ["1", "Jules Lake", "Jules"], ["2", "Juliet Park", "Jules"]].map(([key, fullName, rosterName]) => ({ key, fullName, rosterName }));
  assert.deepEqual(n(saved), ["Zac", "Jules Lake", "Juliet Park"]);
  assert.deepEqual(n(saved, { 0: "Zee" })[0], "Zee");
  const named = build({ staff: [{ id: "a", full_name: "Zachary Hill", room_id: "T", roster_name: " Zac " }], shifts: [shift("a", 0, "T")] });
  assert.deepEqual([S.rosterSheet(named, { showCounts: false }).rows[0].name, named.savesNames, build().savesNames], ["Zac", true, false]);
  const r = build({ shifts: [shift("gone", 0, "T")] });
  assert.equal(row(r, "gone"), "8:30–2:30 Tainui | — | — | — | —");
  assert.match(r.checks[0], /name couldn't be found/);
});

test("one room: its shifts, its own people's leave, recorded cover, and no whole-centre total", () => {
  const booked = { rooms: [{ room: ROOMS[0], days: [1, 2, 3, 4, 5] }, { room: ROOMS[1], days: [9, 9, 9, 9, 9] }], total: [10, 11, 12, 13, 14] };
  const r = build({ roomId: "T", booked, staff: [["a", "T"], ["b", "P"], ["c", "P"], ["d", "P"]].map(([id, room_id]) => ({ id, full_name: `${id} Test`, room_id })),
    shifts: [shift("b", 0, "T"), shift("b", 1, "P"), shift("c", 0, "P"), shift("d", 2, "float", "08:30", "14:30", { cover_room_id: "T", cover_start: "12:00", cover_end: "13:00" })], leave: [leave("a", "annual", day(0), day(4)), leave("c", "annual", day(1), day(4)), leave("b", "annual", day(3))] });
  assert.deepEqual(r.people.map((p) => p.key).sort(), ["a", "b", "d"]);
  assert.equal(row(r, "b"), "8:30–2:30 Tainui | elsewhere | — | AL | —");
  assert.equal(r.room.name, "Tainui");
  assert.deepEqual(r.counts.rooms.map((x) => x.name), ["Tainui"]);
  assert.equal(r.counts.total, null);
  assert.equal(S.rosterSheet(r, { showCounts: true }).roomOnly, "Tainui");
});

test("counts that couldn't be read are missing, never zero; a closed day is a real zero", () => {
  assert.equal(build({ shifts: [shift("a", 0, "T")] }).counts, null);
  const r = build({ booked: { rooms: [{ room: ROOMS[0], days: [0, 4, 4, 6, 5] }, { room: null, days: [0, 1, 0, 0, 0] }], total: [0, 5, 4, 6, 5] } });
  assert.deepEqual(r.counts.rooms.map((x) => [x.name, x.days[0]]), [["Tainui", 0], ["No room set", 0]]);
});

test("dates, times, notices, status and file names", () => {
  assert.equal(S.weekRange("2026-12-28"), "28 December 2026 – 1 January 2027");
  assert.equal(S.weekRange("2026-11-30"), "30 November – 4 December 2026");
  assert.deepEqual(S.weekDates("2026-12-28"), ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01"]);
  assert.equal(row(build({ weekStartDate: "2026-12-28", leave: [leave("a", "stat_taken", "2027-01-01")], shifts: [] }), "a"), "— | — | — | — | STAT");
  assert.deepEqual([["08:30", "14:30"], ["12:00", "18:30"], ["06:30", "14:30"], ["14:00", "19:15"]].map(([a, b]) => S.shareTimes(a, b)), ["8:30–2:30", "12:00–6:30", "6:30am–2:30pm", "2:00pm–7:15pm"]);
  const closed = { ...open, kind: "closed" };
  assert.deepEqual(build({ days: { [day(0)]: { ...closed, christmas: true }, [day(1)]: { ...closed, christmas: true }, [day(2)]: closed, [day(3)]: { ...open, kind: "reduced", opens: "08:30", closes: "14:30" } } }).notices,
    [{ when: "Mon 4 Jan – Tue 5 Jan", text: "Closed for the Christmas break" }, { when: "Wed 6 Jan", text: "Centre closed" }, { when: "Thu 7 Jan", text: "Open 8:30am–2:30pm" }]);
  const reviewed = build({ week: { status: "approved", needs_review: true } });
  assert.equal(reviewed.needsReview, true);
  assert.equal(build({ week: { status: "draft", needs_review: true } }).needsReview, false);
  assert.equal(S.shareFileName({ ...reviewed, centreName: "Beach Kids Waihī" }), "Beach-Kids-Waihi-Weekly-Roster-2027-01-04-Approved-Needs-Review.jpg");
  assert.equal(S.shareFileName(build({ roomId: "T" })), "Example-centre-Weekly-Roster-2027-01-04-Tainui-Draft.jpg");
  assert.equal(build().people.length, 0);
});

test("nothing private leaves the builder, even when it's on the records", () => {
  const secret = "PRIVATE";
  const r = build({
    shifts: [{ ...shift("a", 0, "T"), notes: `${secret} note`, pay_rate: secret, covering_for_staff_id: secret }, { ...shift("a", 1, null), notes: `admin ${secret}` }],
    leave: [{ ...leave("a", "annual", day(2)), notes: secret, private_notes: secret, paid_hours: 7.77 }, { ...leave("b", "sick", day(0), day(4)), notes: secret }],
    staff: [{ id: "a", full_name: "Ari Test", room_id: "T", pay_rate: secret, email: secret, tax_code: secret }],
  });
  assert.equal(row(r, "a"), "8:30–2:30 Tainui | 8:30–2:30 Admin | AL | — | —");
  assert.ok(!/PRIVATE|7\.77|sick|pay|notes/i.test(JSON.stringify(r)));
  const sheet = S.rosterSheet(r, { showCounts: true });
  assert.deepEqual(Object.keys(sheet).sort(), ["centre", "counts", "heads", "needsReview", "notices", "range", "roomOnly", "rows", "status"]);
  assert.deepEqual(Object.keys(sheet.rows[0]).sort(), ["days", "name"]);
  assert.ok(!JSON.stringify(layoutRoster(sheet, measure)).includes('"a"'));
});

test("the page grows: everyone, all five days and the key stay inside it", () => {
  const long = "Wilhelmina-Alexandrina Te Whakaruruhau-Montgomery";
  const rooms = [...ROOMS, { id: "X", name: "Kōwhai Extension Learning Space", color: "other" }];
  const people = Array.from({ length: 34 }, (_, i) => ({ id: `s${i}`, full_name: i ? `Person${i} Test` : long, room_id: "T" }));
  const shifts = people.flatMap((p) => [0, 1, 2, 3, 4].flatMap((d) => (p.id === "s0" ? [shift(p.id, d, "X", "06:00", "10:00"), shift(p.id, d, "T", "11:00", "14:00"), shift(p.id, d, "float", "15:00", "19:30", { cover_room_id: "X", cover_start: "15:00", cover_end: "16:00" })] : [shift(p.id, d, "P")])));
  const sheet = S.rosterSheet(build({ staff: people, rooms, shifts }), { showCounts: true, corrections: { s0: long } });
  const { ops, height } = layoutRoster(sheet, measure);
  for (const o of ops.filter((x) => x.t === "text")) {
    const w = measure(o.text, o.size, o.weight), left = o.align === "left" ? o.x : o.align === "right" ? o.x - w : o.x - w / 2;
    assert.ok(left >= 9 && left + w <= PAGE_WIDTH - 9 && o.y > 0 && o.y < height, o.text);
    assert.ok(o.size >= 13.5, `${o.text} ${o.size}`);
  }
  const words = ops.filter((o) => o.t === "text").map((o) => o.text);
  for (let i = 1; i < 34; i++) assert.ok(words.includes(`Person${i} T`));
  assert.equal(words.filter((w) => w === "8:30–2:30").length, 33 * 5);
  assert.ok(words.includes("Annual leave") && words.includes("No shift"));
  const one = layoutRoster({ ...sheet, rows: sheet.rows.slice(1, 2) }, measure).height, two = layoutRoster({ ...sheet, rows: sheet.rows.slice(1, 3) }, measure).height;
  assert.ok(two - one >= 73 && two - one <= 75);
});

test("another centre never gets the Beach Kids logo", () => {
  const images = (centre) => layoutRoster(S.rosterSheet(build({ centreName: centre }), { showCounts: false }), measure).ops.filter((o) => o.t === "image").map((o) => o.key);
  assert.ok(!images("Example centre").includes("centre"));
  assert.ok(images("Beach Kids Waihī").includes("centre"));
});

const O = load("@/lib/roster-share-order");

test("own order: latest people only, new ones last, nobody twice and nobody lost", () => {
  const P = (...k) => k.map((key) => ({ key }));
  const keys = (people, order) => O.applyOrder(people, order).map((p) => p.key).join("");
  assert.equal(keys(P("a", "b", "c"), ["c", "a", "b"]), "cab");
  assert.equal(keys(P("a", "b", "c", "d"), ["c", "a"]), "cabd"); // added later: at the bottom
  assert.equal(keys(P("a", "c"), ["c", "b", "a"]), "ca"); // no longer on the roster
  assert.equal(keys(P("a", "b"), ["b", "b", "zz", "b"]), "ba");
  for (const none of [null, [], ["gone"]]) assert.equal(keys(P("a", "b"), none), "ab");
  assert.deepEqual(O.moveKey(["a", "b", "c"], 0, 2), ["b", "c", "a"]);
  assert.deepEqual(O.moveKey(["a", "b", "c"], 2, -5), ["c", "a", "b"]);
  const same = ["a", "b"]; assert.equal(O.moveKey(same, 1, 9), same);
});

test("working staff first: any real shift counts, everyone keeps their place in the group", () => {
  const people = ["al", "room", "stat", "float", "mixed", "oncall", "admin", "cover", "both"];
  const staff = people.map((id) => ({ id, full_name: `${id} Test`, room_id: "T" }));
  const r = build({ staff, onCall: [{ id: "o", staff_id: "oncall", on_date: day(1), start_time: null, end_time: null, notes: null }],
    shifts: [shift("room", 2, "T"), shift("float", 1, "float"), shift("mixed", 0, "P"), shift("admin", 3, "admin"), shift("cover", 1, "float", "08:30", "14:30", { cover_room_id: "O", cover_start: "12:00", cover_end: "13:00" })],
    leave: [leave("al", "annual", day(0), day(4)), leave("stat", "stat_taken", day(0)), leave("mixed", "annual", day(1), day(4)), leave("both", "stat_taken", day(0)), leave("both", "annual", day(1), day(4))] });
  const byKey = (k) => r.people.find((p) => p.key === k);
  assert.deepEqual(O.workingFirst(people.map(byKey)), ["room", "float", "mixed", "admin", "cover", "al", "stat", "oncall", "both"]);
  // In one room's image, working only in another room isn't a shift.
  const t = build({ roomId: "T", staff, shifts: [shift("al", 0, "P"), shift("room", 0, "T")], leave: [leave("al", "annual", day(1))] });
  assert.deepEqual(t.people.find((p) => p.key === "al").days[0].map((e) => e.kind), ["elsewhere"]);
  assert.deepEqual(O.workingFirst(t.people), ["room", "al"]);
});

test("own order on the sheet: only the rows move, and names never change with it", () => {
  const { roster } = example(PAGE1, { days: { [MON]: { ...open, kind: "holiday" } } });
  const plain = S.rosterSheet(roster, { showCounts: true }), order = [...roster.people].reverse().map((p) => p.key), moved = S.rosterSheet(roster, { showCounts: true, order });
  assert.deepEqual(moved.rows, [...plain.rows].reverse());
  assert.deepEqual({ ...moved, rows: 0 }, { ...plain, rows: 0 });
  assert.equal(layoutRoster(moved, measure).height, layoutRoster(plain, measure).height);
  const twins = { ...roster, people: [{ key: "1", fullName: "Jo Lee", days: [] }, { key: "2", fullName: "Jo Lee", days: [] }] };
  assert.deepEqual(S.rosterSheet(twins, { showCounts: false, order: ["2", "1"] }).rows.map((x) => x.name), ["Jo Lee 2", "Jo Lee 1"]);
  assert.deepEqual(S.rosterSheet(roster, { showCounts: true, order: null }), plain);
});

test("own order is kept per person, centre, week and room, holds ids only, and survives bad storage", () => {
  const store = new Map();
  const was = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const set = (v) => Object.defineProperty(globalThis, "localStorage", { value: v, configurable: true, writable: true });
  set({ getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) });
  try {
    const s = { userId: "me", centre: "Beach Kids", week: MON, roomId: null };
    assert.equal(O.readOrder(s), null);
    assert.equal(O.writeOrder(s, ["b", "a"]), true);
    assert.deepEqual(O.readOrder(s), ["b", "a"]);
    for (const other of [{ userId: "you" }, { centre: "Other" }, { week: "2027-01-11" }, { roomId: "T" }]) assert.equal(O.readOrder({ ...s, ...other }), null);
    assert.deepEqual([...store.values()], ['["b","a"]']);
    for (const bad of ["{", "5", '{"a":1}', "[]", "[1,null]", '"x"']) { store.set(O.orderKey(s), bad); assert.equal(O.readOrder(s), null, bad); }
    store.set(O.orderKey(s), '["a",7,"a","b",""]'); assert.deepEqual(O.readOrder(s), ["a", "b"]);
    O.writeOrder(s, null); assert.equal(store.size, 0);
    set({ getItem() { throw new Error(); }, setItem() { throw new Error(); }, removeItem() { throw new Error(); } });
    assert.equal(O.writeOrder(s, ["c"]), false);
    assert.deepEqual(O.readOrder(s), ["c"]); // still holds until reload
    O.writeOrder(s, null); assert.equal(O.readOrder(s), null);
  } finally {
    if (was) Object.defineProperty(globalThis, "localStorage", was); else delete globalThis.localStorage;
  }
});

test("roster names: managers and admins only, and only that one field is written", async () => {
  const attempt = async (role, names, error = null, rows = [{ id: "a" }]) => {
    const writes = [];
    const db = { from: (table) => ({ update(v) { writes.push([table, v]); return this; }, eq() { return this; }, select: async () => ({ data: rows, error }) }) };
    const result = await load("@/lib/actions/roster-share", { "next/cache": { revalidatePath() {} }, "@/lib/supabase/server": { createClient: () => db }, "@/lib/data/profiles": { getCurrentProfile: async () => (role ? { role } : null) }, "@/lib/data/roster-share": {} }).saveRosterNames(names);
    return { result, writes };
  };
  const one = [{ staffId: "a", name: "  Zac " }];
  for (const role of [null, "kaiako"]) { const r = await attempt(role, one); assert.equal(r.result.ok, false); assert.deepEqual(r.writes, []); }
  assert.deepEqual(await attempt("manager", [...one, { staffId: "b", name: " " }]), { result: { ok: true }, writes: [["staff", { roster_name: "Zac" }], ["staff", { roster_name: null }]] });
  assert.equal((await attempt("admin", [{ staffId: "a", name: "x".repeat(41) }])).writes.length, 0);
  assert.match((await attempt("admin", one, { message: "column staff.roster_name does not exist" })).result.error, /0166/);
  assert.equal((await attempt("admin", one, null, [])).result.ok, false);
});

test("only managers and admins can read it, and an incomplete read is refused", async () => {
  const attempt = async (role, loader) => load("@/lib/actions/roster-share", {
    "next/cache": { revalidatePath() {} }, "@/lib/supabase/server": {},
    "@/lib/data/profiles": { getCurrentProfile: async () => (role === "throws" ? Promise.reject(new Error()) : role ? { id: "me", role } : null) },
    "@/lib/data/roster-share": { loadShareRoster: loader },
  }).getShareRoster("2027-01-06", null);
  let reads = 0;
  for (const role of [null, "kaiako", "whanau", "something", "throws"]) assert.equal((await attempt(role, async () => (reads++, {}))).ok, false, String(role));
  assert.equal(reads, 0);
  for (const role of ["admin", "manager"]) assert.deepEqual(await attempt(role, async (week) => week), { ok: true, viewer: "me", roster: MON });
  const failed = await attempt("admin", async () => { throw new Error("secret detail"); });
  assert.equal(failed.ok, false);
  assert.ok(!/secret/.test(failed.error));
});
