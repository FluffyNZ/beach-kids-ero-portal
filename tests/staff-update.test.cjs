// Monthly staff update (0167): dates, suggestions and the email itself. Made-up people only.
const test = require("node:test"), assert = require("node:assert"), fs = require("fs"), path = require("path"), Module = require("module");
const ts = require("typescript"), root = path.join(__dirname, "..", "src");
const load0 = Module._resolveFilename;
Module._resolveFilename = function (r, ...a) { if (r === "server-only") return load0.call(this, "node:path", ...a); if (r.startsWith("@/")) { const b = path.join(root, r.slice(2)); for (const x of [".ts", ".tsx", "/index.ts"]) if (fs.existsSync(b + x)) return b + x; } if (r.startsWith(".") && a[0]?.filename) { const b = path.resolve(path.dirname(a[0].filename), r); for (const x of [".ts", ".tsx"]) if (fs.existsSync(b + x)) return b + x; } return load0.call(this, r, ...a); };
for (const e of [".ts", ".tsx"]) require.extensions[e] = (m, f) => m._compile(ts.transpileModule(fs.readFileSync(f, "utf8"), { compilerOptions: { module: "commonjs", target: "es2020", jsx: "react-jsx", esModuleInterop: true } }).outputText, f);
const S = require("../src/lib/staff-update/suggest.ts"), R = require("../src/lib/staff-update/render.ts"), I = require("../src/lib/staff-update/ideas.ts");

const week = (from, kinds) => Object.fromEntries(kinds.map((kind, i) => { const k = new Date(Date.parse(from) + i * 864e5).toISOString().slice(0, 10); return [k, { date: k, kind }]; }));
const copy = (o = {}) => ({ edition: { month: "2027-01-01", kind: "monthly", subject: "January at Beach Kids", preheader: "", greeting: "Kia ora team,", intro: "Hello <b>all</b>", signoff: "Thanks.", signoffNames: "E & A", replyLead: null, remindDays: null, ...o.edition }, person: { name: "Casey Rivers", hasLogin: true, ...o.person }, rounds: o.rounds ?? [], items: o.items ?? [] });
const TOKEN = "ab".repeat(32);
const round = { id: "r1", assignmentId: "11111111-1111-4111-8111-111111111111", policyId: "p", versionId: "v", policyTitle: "Supervision", version: 3, purpose: "draft_review", heading: "Who's picking up?", scenario: "A call at 2.40 pm.", question: "", about: "", changeSummary: "", opensOn: "2027-01-11", dueOn: "2027-01-25", feedbackUntil: "2027-01-25", minutes: null, leads: [{ id: "l", name: "Amy" }] };

test("February's public holidays come with the date they fall on and the day they're observed", () => {
  const h = S.holidaySuggestions("2027-01-01"), by = Object.fromEntries(h.map((x) => [x.title, x]));
  assert.equal(by["Auckland Anniversary Day"].startsOn, "2027-02-01");
  assert.equal(by["Waitangi Day"].startsOn, "2027-02-06");
  assert.equal(by["Waitangi Day"].observedOn, "2027-02-08");
});
test("The link opens one person's own review and nothing that expires", () => {
  const m = R.renderStaffUpdate(copy({ rounds: [round] }), { token: TOKEN });
  assert.match(m.html, new RegExp(`/update/${TOKEN}/review/11111111`));
  assert.doesNotMatch(m.html, /supabase|\.pdf|\/my\//);
  assert.match(m.text, new RegExp(`/update/${TOKEN}/review/11111111`));
});
test("Words are escaped, and empty sections are left out", () => {
  const m = R.renderStaffUpdate(copy());
  assert.match(m.html, /Hello &lt;b&gt;all/);
  assert.doesNotMatch(m.html, /Need to know|You said|undefined|null/);
});
test("Previews and tests never carry a real link", () => {
  for (const o of [{}, { preview: true }, { test: true }]) { const m = R.renderStaffUpdate(copy({ rounds: [round], person: { hasLogin: false } }), o); assert.match(m.html, /\/update\/sample"/); assert.doesNotMatch(m.html, /11111111/); }
});
test("A short private email names only the reader's own review, and a reply's words stay out", () => {
  const person = { name: "Casey Rivers" }, r = [{ assignmentId: round.assignmentId, policyTitle: "Supervision", version: 3, purpose: "draft_review", dueOn: "2027-01-25", minutes: 8 }];
  const m = R.renderNotice("reminder", { person, reviews: r }, TOKEN);
  assert.match(m.text, /25 January/); assert.doesNotMatch(m.text, /of 12|signed by|others/i);
  const y = R.renderNotice("reply", { person, feedbackId: "f", body: "SECRET" }, TOKEN);
  assert.doesNotMatch(y.html + y.subject, /SECRET|Supervision/); assert.match(y.text, new RegExp(`/update/${TOKEN}\\n`));
});
test("The plan for 2027 has eleven reviews and a December for follow-up, always on working days", () => {
  assert.equal(I.PLAN_2027.length, 12);
  for (const p of I.PLAN_2027) for (const d of [p.opens, p.due]) assert.ok(![0, 6].includes(new Date(d + "T00:00:00Z").getUTCDay()), d);
});
test("January 2027 goes on Tuesday the 5th: the first open day after the holidays", () => {
  const st = week("2027-01-01", ["holiday", "weekend", "weekend", "holiday", "open", "open", "open"]), now = new Date("2026-12-24T11:00:00Z");
  assert.deepEqual(S.suggestSendDay("2027-01-01", "09:00", st, true, now), { date: "2027-01-05", issue: null });
  // That morning, once nine has gone, it's the next day.
  assert.equal(S.suggestSendDay("2027-01-01", "09:00", st, true, new Date("2027-01-04T20:30:00Z")).date, "2027-01-06");
});
test("A closed week, an unread calendar or a week that's gone asks a person instead of guessing", () => {
  const now = new Date("2026-12-24T11:00:00Z"), shut = week("2027-01-01", Array(7).fill("closed"));
  for (const r of [S.suggestSendDay("2027-01-01", "09:00", shut, true, now), S.suggestSendDay("2027-01-01", "09:00", {}, false, now), S.suggestSendDay("2027-01-01", "09:00", shut, true, new Date("2027-01-20T00:00:00Z"))]) { assert.equal(r.date, null); assert.ok(r.issue); }
});
test("Weekends and closed days are questioned", () => {
  assert.match(S.sendDayIssue("2027-01-02", {}, true), /weekend/);
  assert.match(S.sendDayIssue("2027-01-04", week("2027-01-04", ["holiday"]), true), /closed/);
  assert.equal(S.sendDayIssue("2027-01-05", week("2027-01-05", ["open"]), true), null);
});
