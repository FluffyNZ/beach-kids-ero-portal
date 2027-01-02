// node --test tests/familyboost.test.cjs
// FamilyBoost statements (p224): figures, groups, checks, email and PDF. Made-up families only.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");

function load(name, mocks = {}) {
  if (name in mocks) return mocks[name];
  if (name === "server-only") return {};
  if (!name.startsWith("@/")) return require(name);
  const base = __dirname + "/../src/" + name.slice(2);
  const fileName = fs.existsSync(base + ".ts") ? base + ".ts" : base + ".tsx";
  const compilerOptions = { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX };
  const { outputText } = ts.transpileModule(fs.readFileSync(fileName, "utf8"), { compilerOptions, fileName });
  const exports = (mocks[name] = {});
  require("node:vm").compileFunction(outputText, ["require", "exports"])((id) => load(id, mocks), exports);
  return exports;
}
const shared = {};
const { buildFamilyStatement } = load("@/lib/familyboost/statement", shared);
const { quarterByKey, lastCompleted } = load("@/lib/familyboost/quarters", shared);
const { groupOf, holdsOn, sendState, safeToRepeat, HELD, UNCONFIRMED } = load("@/lib/familyboost/groups", shared);
const { changesSince } = load("@/lib/familyboost/stored", shared);
const { deskRow, deskSummary, blockersIn } = load("@/lib/familyboost/desk", shared);
const { renderFamilyBoostEmail, greetingName } = load("@/lib/email/familyboost-email", shared);
const { buildFamilyBoostPdf } = load("@/lib/familyboost/pdf", shared);

const Q4 = quarterByKey("2026-Q4"), Q1 = quarterByKey("2027-Q1"), Q2 = quarterByKey("2027-Q2");
const CENTRE = { name: "Example Centre", address: "1 Test Street", licenceNumber: "12345", gstRegistered: true, gstNumber: "12-345-678", email: "office@example.invalid", phone: "027 000 0000" };
const LOADED = { preferences: true, centre: true, history: true, calendar: true };
let n = 0;
const detail = (fee, x = {}) => ({ v: 1, basis: "hourly", booked_hours: 12, ece_hours: 0, charged_hours: 12, hourly_rate: 10, base_fee: fee, sibling_discount: 0, other_discounts: 0, fee_total: fee, days: { mon: 6, wed: 6 }, ...x });
const line = (fee, x = {}) => ({ id: `l${++n}`, child_id: "k1", child_name: "Mia Test", room_name: "", fee_total: fee, winz_payment: 0, parent_pays: fee - (x.winz_payment ?? 0), is_estimated: false, fee_detail: detail(fee, x.detail), ...x });
const inv = (week, status, lines, x = {}) => ({ id: `i${++n}`, invoice_number: `T-${n}`, bill_payer_id: "p1", week_start_date: week, status, total_due: lines.reduce((t, l) => t + l.parent_pays, 0), line_items: lines, ...x });
const build = (x = {}) => buildFamilyStatement({ quarter: Q4, payer: { id: "p1", full_name: "Sam Test", email: "sam@example.invalid" }, children: new Map([["k1", { id: "k1", fullName: "Mia Test", startDate: null, leavingDate: null, status: "active", hasWinz: false }]]), invoices: [], historical: [], centre: CENTRE, ...x });
const kinds = (s, level) => s.issues.filter((i) => !level || i.level === level).map((i) => i.kind);
const hist = (week, net, x = {}) => ({ id: `h${++n}`, childId: "k1", childName: "Mia Test", billPayerId: "p1", weekStart: week, periodStart: week, periodEnd: week, fees: net, discounts: 0, winz: 0, net, status: "confirmed", ...x });
const stored = (statement, x = {}) => ({ id: "s1", quarterKey: "2026-Q4", billPayerId: "p1", number: "FB-2026Q4-0001", version: 1, replaces: null, status: "approved", issuedDate: "2027-01-05", fees: statement.fees, subsidies: statement.subsidies, net: statement.net, snapshot: { v: 1, statement, centre: CENTRE, replacesNumber: null }, approvedAt: "2027-01-05T00:00:00Z", scheduledFor: null, sendAttempts: 0, lastSendError: null, sentAt: null, sentToEmail: null, supersededAt: null, claimedAt: null, lastAttemptAt: null, scheduledBy: null, recipient: statement.caregiver.email, ...x });
const rowOf = (current, st, x = {}) => {
  const email = "email" in x ? x.email : "sam@example.invalid", optedOut = x.optedOut ?? false;
  const base = { current, stored: st, changes: st ? changesSince(st, current, { email, centre: x.centre ?? CENTRE }) : [], optedOut };
  return { billPayerId: x.id ?? "p1", ...base, history: [], email, group: groupOf(base), holds: holdsOn({ ...base, email, loaded: { ...LOADED, ...x.loaded } }) };
};

test("net fees: issued and paid count once; drafts, voids and other quarters don't", () => {
  const s = build({ invoices: [inv("2026-12-07", "sent", [line(100)]), inv("2026-12-14", "paid", [line(50)]), inv("2026-12-14", "void", [line(999)]), inv("2027-01-11", "sent", [line(999)])] });
  assert.equal(s.net, 150);
  assert.equal(s.status, "ready");
  const d = build({ invoices: [inv("2026-12-07", "sent", [line(100)]), inv("2026-12-14", "draft", [line(40)])] });
  assert.equal(d.net, 100);
  assert.equal(d.status, "review");
  const i = d.issues.find((x) => x.kind === "not_issued").invoice;
  assert.deepEqual([i.draft, i.amount, i.effect, i.start, i.end], [true, 40, 40, "2026-12-14", "2026-12-18"]);
});
test("each discount and subsidy comes off once", () => {
  const s = build({ invoices: [inv("2026-12-07", "sent", [line(90, { winz_payment: 30, detail: { base_fee: 100, sibling_discount: 10 } })])] });
  assert.deepEqual([s.fees, s.discounts, s.winz, s.subsidies, s.net], [100, 10, 30, 40, 60]);
  assert.equal(s.fees - s.subsidies, s.net);
});
test("an adjusted subsidy changes the net, and one above the fee is blocked", () => {
  const before = build({ invoices: [inv("2026-12-07", "sent", [line(100, { winz_payment: 30 })])] });
  const after = build({ invoices: [inv("2026-12-07", "sent", [line(100, { winz_payment: 45 })])] });
  assert.deepEqual([before.net, after.net], [70, 55]);
  assert.match(changesSince(stored(before), after, { email: "sam@example.invalid", centre: CENTRE })[0].text, /\$70\.00.*\$55\.00/);
  assert.ok(kinds(build({ invoices: [inv("2026-12-07", "sent", [line(20, { winz_payment: 30 })])] }), "block").includes("subsidy"));
});
test("confirmed weeks before Earlydesk add on once; estimates hold; the same week twice is blocked", () => {
  assert.equal(build({ invoices: [inv("2026-12-07", "sent", [line(100)])], historical: [hist("2026-10-05", 80)] }).net, 180);
  const est = build({ historical: [hist("2026-10-05", 80, { status: "estimate" })] });
  assert.deepEqual([est.net, kinds(est, "block")[0]], [0, "unverified"]);
  assert.ok(kinds(build({ invoices: [inv("2026-10-05", "sent", [line(80)])], historical: [hist("2026-10-05", 80)] }), "block").includes("duplicate"));
});
test("a waived week and a $0 draft", () => {
  const waived = line(0, { detail: { days: { mon: 6 }, waived: { amount: 80, reason: null, kind: "waiver" } } });
  const s = build({ invoices: [inv("2026-12-07", "sent", [line(100)]), inv("2026-12-14", "sent", [waived])] });
  assert.deepEqual([s.net, s.status], [100, "ready"]);
  const z = build({ invoices: [inv("2026-12-07", "sent", [line(100)]), inv("2026-12-14", "draft", [waived])] });
  const i = z.issues.find((x) => x.kind === "not_issued").invoice;
  assert.deepEqual([z.status, i.effect, i.waived], ["review", 0, true]);
  assert.equal(build({ invoices: [inv("2026-12-14", "sent", [waived])] }).status, "no_fees");
});

test("the week spanning New Year follows the days each child was charged for", () => {
  const week = "2026-12-28"; // Mon 28 Dec to Fri 1 Jan
  const both = (days, fee = 60, x = {}) => [Q4, Q1].map((quarter) => build({ quarter, invoices: [inv(week, "sent", [line(fee, { detail: { days, ...x } })])] }));
  assert.deepEqual(both({ mon: 6, wed: 6 }).map((s) => s.net), [60, 0]);
  assert.deepEqual(both({ fri: 6 }).map((s) => s.net), [0, 60]);
  assert.deepEqual(both({ thu: 6, fri: 6 }).map((s) => s.net), [30, 30]);
  assert.deepEqual(both({ thu: 8, fri: 4 }).map((s) => s.net), [40, 20]);
  for (const s of both({ thu: 8, fri: 4 })) assert.equal(s.status, "ready");
});
test("split weeks never gain or lose a cent", () => {
  for (const fee of [0.01, 33.33, 48.24, 100.01, 145.55]) for (const days of [{ tue: 5, thu: 2 }, { mon: 1, wed: 1, fri: 1 }, { wed: 7, thu: 3.5 }]) {
    const parts = [Q1, Q2].map((quarter) => build({ quarter, invoices: [inv("2027-03-29", "sent", [line(fee, { winz_payment: Math.min(fee, 10.01), parent_pays: Math.round((fee - Math.min(fee, 10.01)) * 100) / 100, detail: { days } })])] }).net);
    assert.equal(Math.round((parts[0] + parts[1]) * 100), Math.round((fee - Math.min(fee, 10.01)) * 100), `${fee} ${JSON.stringify(days)}`);
  }
});
test("one fee across both quarters is flagged, and needs someone to say it's right", () => {
  for (const x of [{ basis: "fixed" }, { ece_hours: 6 }, { days: undefined }]) {
    const s = build({ invoices: [inv("2026-12-28", "sent", [line(60, { detail: { days: { thu: 6, fri: 6 }, ...x } })])] });
    assert.ok(kinds(s, "confirm").includes("allocation"), JSON.stringify(x));
    assert.equal(s.status, "review");
    const row = deskRow(rowOf(s, null), new Date());
    assert.deepEqual([row.group, row.canApprove, row.needsTick], ["review", true, true]);
  }
});
test("a draft only for next quarter's days doesn't hold this one", () => {
  const s = build({ invoices: [inv("2026-12-07", "sent", [line(100)]), inv("2026-12-28", "draft", [line(40, { detail: { days: { fri: 6 } } })])] });
  assert.equal(s.status, "ready");
});
test("parents who share care each get only their own invoices", () => {
  const a = build({ payer: { id: "p1", full_name: "Ana Test", email: "a@example.invalid" }, invoices: [inv("2026-12-07", "sent", [line(70)])] });
  const b = build({ payer: { id: "p2", full_name: "Ben Test", email: "b@example.invalid" }, invoices: [inv("2026-12-07", "sent", [line(30)])] });
  assert.deepEqual([a.net, b.net, a.children[0].childName, b.children[0].childName], [70, 30, "Mia Test", "Mia Test"]);
});
test("siblings each have their own sub-total", () => {
  const s = build({ invoices: [inv("2026-12-07", "sent", [line(70), line(45, { child_id: "k2", child_name: "Luca Test" })])] });
  assert.deepEqual(s.children.map((c) => [c.childName, c.net]), [["Luca Test", 45], ["Mia Test", 70]]);
  assert.equal(s.net, 115);
});
test("the last finished quarter", () => {
  assert.equal(lastCompleted("2027-01-02").key, "2026-Q4");
  assert.equal(lastCompleted("2026-12-31").key, "2026-Q3");
  assert.equal(lastCompleted("2027-04-01").key, "2027-Q1");
});

const ready = () => build({ invoices: [inv("2026-12-07", "sent", [line(100)])] });
test("groups: one each, and they add up", () => {
  const held = build({ invoices: [inv("2026-12-14", "draft", [line(40)])] }), none = build({ invoices: [inv("2026-12-07", "paid", [line(0)])] });
  const rows = [rowOf(ready(), null), rowOf(ready(), null, { email: null }), rowOf(held, null), rowOf(none, null), rowOf(ready(), null, { optedOut: true }), rowOf(ready(), stored(ready())), rowOf(ready(), stored(ready(), { status: "sent", sentAt: "2027-01-05T01:00:00Z" }))].map((r) => deskRow(r, new Date()));
  const s = deskSummary(rows);
  assert.deepEqual([s.all, s.approve, s.review, s.none, s.delivery, s.withEmail, s.pdfOnly, s.sent], [7, 2, 1, 2, 2, 1, 1, 1]);
  assert.equal(s.approve + s.review + s.none + s.delivery, s.all);
  assert.equal(blockersIn(rows)[0].title, "1 statement needs an invoice checked");
});
test("a zero total with something unresolved is a review, not No statement", () => {
  assert.equal(rowOf(build({ invoices: [inv("2026-12-14", "draft", [line(0)])] }), null).group, "review");
});
test("an approved statement waits if anything moves", () => {
  const was = ready(), st = stored(was);
  assert.deepEqual(rowOf(ready(), st).holds, []);
  const more = build({ invoices: [inv("2026-12-07", "sent", [line(120)])] });
  const draft = build({ invoices: [inv("2026-12-07", "sent", [line(100)]), inv("2026-12-14", "draft", [line(40)])] });
  const cases = [[rowOf(more, st), "changed"], [rowOf(draft, st), "issue"], [rowOf(null, st), "changed"], [rowOf(ready(), st, { email: "new@example.invalid" }), "changed"], [rowOf(ready(), st, { centre: { ...CENTRE, address: "2 Other Street" } }), "changed"], [rowOf({ ...ready(), caregiver: { ...was.caregiver, name: "Sam Other" } }, st), "changed"]];
  for (const [r, kind] of cases) { assert.equal(r.group, "review"); assert.ok(r.holds.some((h) => h.kind === kind), kind); }
});
test("opt-outs, missing and broken addresses, and anything unreadable are held; the statement stays approved", () => {
  const st = stored(ready());
  assert.ok(rowOf(ready(), st, { optedOut: true }).holds.some((h) => h.kind === "opted_out"));
  const none = stored(ready(), { recipient: null });
  assert.deepEqual(rowOf(ready(), none, { email: null }).holds.map((h) => h.kind), ["email"]);
  assert.equal(rowOf(ready(), none, { email: null }).group, "delivery");
  assert.ok(rowOf(ready(), stored(ready(), { recipient: "sam@nowhere" }), { email: "sam@nowhere" }).holds.some((h) => h.kind === "email"));
  for (const k of ["preferences", "centre", "history", "calendar"]) assert.ok(rowOf(ready(), st, { loaded: { [k]: false } }).holds.some((h) => h.kind === "missing"), k);
});
test("a confirmed new address goes; only the address changing asks for that, not a new statement", () => {
  const changed = deskRow(rowOf(ready(), stored(ready()), { email: "new@example.invalid" }), new Date());
  assert.deepEqual([changed.confirmEmail, changed.canApprove, changed.corrects], ["new@example.invalid", false, null]);
  assert.deepEqual(rowOf(ready(), stored(ready(), { recipient: "New@example.invalid" }), { email: "new@example.invalid" }).holds, []);
});
test("a sent statement only comes back for changed figures or names", () => {
  const st = stored(ready(), { status: "sent", sentAt: "2027-01-05T01:00:00Z" });
  assert.equal(rowOf(ready(), st, { email: "new@example.invalid", centre: { ...CENTRE, address: "2 Other Street" } }).group, "delivery");
  const r = deskRow(rowOf(build({ invoices: [inv("2026-12-07", "sent", [line(120)])] }), st), new Date());
  assert.deepEqual([r.group, r.canApprove, r.corrects], ["review", true, "FB-2026Q4-0001"]);
});
test("where an unfinished send stands", () => {
  const now = new Date("2027-01-06T00:00:00Z"), ago = (h) => new Date(now.getTime() - h * 3600e3).toISOString();
  const s = (lastSendError, claimedAt = null, lastAttemptAt = null) => ({ lastSendError, claimedAt, lastAttemptAt });
  assert.equal(sendState(s(null, ago(0.1)), now), "sending");
  assert.equal(sendState(s(null, ago(1)), now), "unconfirmed");
  assert.equal(sendState(s(UNCONFIRMED + "x"), now), "unconfirmed");
  assert.equal(sendState(s(HELD + "x"), now), "held");
  assert.equal(sendState(s("Refused"), now), "failed");
  assert.deepEqual([safeToRepeat(s("", null, ago(2)), now), safeToRepeat(s("", null, ago(25)), now), safeToRepeat(s(""), now)], [true, false, false]);
});

const mail = (x = {}) => renderFamilyBoostEmail({ caregiver: "Sam Ellis", quarter: Q4, centreName: "Beach Kids Waihi", ...x });
test("the email: approved words, no dollar figure, the right dates", () => {
  const e = mail();
  assert.equal(e.subject, "Your FamilyBoost statement | October–December 2026 | Beach Kids Waihi");
  assert.equal(e.preheader, "Save the attached PDF for myIR. Here’s how to claim.");
  for (const part of [e.html, e.text]) {
    assert.doesNotMatch(part, /\$\d/);
    for (const t of ["1 October to 31 December 2026", "There’s nothing to pay from this email.", "only one of you can register", "Leave out any weekly invoices for the same fees.", "Please keep IRD numbers and bank details in myIR.", "https://www.ird.govt.nz/familyboost/claim-your-familyboost", "can-you-get-familyboost", "register-for-familyboost"]) assert.ok(part.includes(t), t);
    assert.doesNotMatch(part, /eligible childcare fees|you will get|your refund/i);
  }
});
test("older quarters, corrections and tests", () => {
  assert.match(mail({ older: true }).text, /FamilyBoost periods and select the quarter you need \(October–December 2026\)/);
  const c = mail({ replaces: "FB-2026Q4-0001" });
  assert.match(c.text, /This PDF replaces statement FB-2026Q4-0001\. If you’ve already claimed these fees, contact Inland Revenue about the correction\. Please don’t claim the same fees twice\./);
  assert.match(c.html, /familyboost\/update-a-claim/);
  const t = mail({ test: true });
  assert.ok(t.subject.startsWith("[Test] ") && /TEST: sent to a test address only/.test(t.text) && /<strong>Test\.<\/strong>/.test(t.html));
});
test("greetings", () => {
  for (const [name, hi] of [["Sam Ellis", "Sam"], ["Sam & Alex Ellis", "Sam and Alex"], ["Sam and Alex Ellis", "Sam and Alex"], ["The Ellis Family", ""], ["Ellis Whānau", ""], ["Mr S Ellis", ""], ["", ""], ["Aroha Morgan (test)", "Aroha"]]) assert.equal(greetingName(name), hi, name);
  assert.match(mail({ caregiver: "" }).html, />Kia ora,<\/p>/);
  assert.ok(mail({ caregiver: "<b>Sam" }).html.includes("&lt;b&gt;Sam"));
});
test("the PDF: what Inland Revenue asks for, a clean title, GST only if registered", () => {
  const s = build({ invoices: [inv("2026-12-07", "sent", [line(90, { winz_payment: 30, detail: { base_fee: 100, sibling_discount: 10 } })])] });
  const text = (b) => Buffer.from(b).toString("latin1");
  const pdf = text(buildFamilyBoostPdf(s, CENTRE, { number: "FB-2026Q4-0001", issued: "2027-01-05" }));
  for (const t of ["FamilyBoost Quarterly Statement", "FB-2026Q4-0001", "Issued 5 January 2027|Issued 5 Jan 2027", "Example Centre", "1 Test Street", "Licence number 12345", "GST number 12-345-678", "Sam Test", "Mia Test", "\\$60\\.00", "Total net fee payable for period"]) assert.match(pdf, new RegExp(t), t);
  const title = /\/Title <FEFF([0-9A-F]+)>/.exec(pdf);
  assert.equal(title[1].match(/.{4}/g).map((h) => String.fromCharCode(parseInt(h, 16))).join(""), "FamilyBoost Quarterly Statement 1 October – 31 December 2026");
  const no = text(buildFamilyBoostPdf(s, { ...CENTRE, gstRegistered: false }, { number: null, issued: null }));
  assert.doesNotMatch(no, /GST number|include GST/);
});
test("the PDF keeps the last sub-total, total and notes together, and never cuts a name", () => {
  const long = "Alexandria-Wilhelmina Te Rangimarie Montgomery-Featherstonehaugh Papadopoulos-Van Der Westhuizen";
  for (let kids = 1; kids <= 14; kids++) {
    const s = build({ payer: { id: "p1", full_name: long, email: null }, invoices: [inv("2026-12-07", "sent", Array.from({ length: kids }, (_, i) => line(50, { child_id: null, child_name: `Child ${String.fromCharCode(65 + i)}`, winz_payment: 10, detail: { base_fee: 55, sibling_discount: 5 } })))] });
    const pages = Buffer.from(buildFamilyBoostPdf(s, CENTRE, { number: "FB-2026Q4-0001", issued: "2027-01-05" })).toString("latin1").split("/Type /Page /Parent").slice(1);
    const last = pages[pages.length - 1];
    assert.ok(/\(Sub-total\)/.test(last) && /Total net fee payable/.test(last) && /Not included:/.test(last), `${kids} children`);
    for (const w of long.split(" ")) assert.ok(pages[0].includes(w), w);
    for (const p of pages) for (const m of p.matchAll(/([\d.-]+) ([\d.-]+) Td/g)) assert.ok(Number(m[2]) > 8, `${kids}: text off the page`);
  }
});
