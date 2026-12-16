// node --test tests/certificate-renewals.test.cjs
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");

// Load the real modules with this project's @/ alias and JSX. No Next server,
// Supabase connection, network calls or changes to Node's module registry.
function load(name, mocks = {}) {
  if (name in mocks) return mocks[name];
  if (!name.startsWith("@/")) return require(name);
  const base = __dirname + "/../src/" + name.slice(2);
  const fileName = fs.existsSync(base + ".ts") ? base + ".ts" : base + ".tsx";
  const compilerOptions = { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX };
  const { outputText } = ts.transpileModule(fs.readFileSync(fileName, "utf8"), { compilerOptions, fileName });
  const exports = (mocks[name] = {});
  require("node:vm").compileFunction(outputText, ["require", "exports"])((id) => load(id, mocks), exports);
  return exports;
}

const today = "2032-01-01";
const expiry = "2032-03-01"; // 60 days, including 29 February
const teacher = { id: "one", full_name: "Alex Example", email: "alex@example.org", status: "active" };
const scan = { staff_id: teacher.id, category: "qualification", original_filename: "scan.jpg", expiry_date: expiry, id: "scan" };
const profile = { staff_id: teacher.id, registration_status: "Tūturu/Full 1", notes: "Teaching Council register: Alex Example\nRegistration number: 999999\nPractising certificate expiry: 1 March 2032" };

test("only recognised certificates become renewals, using the latest date across categories", () => {
  const { certificateRecords } = load("@/lib/certificates/records");
  const newer = { ...scan, id: "new", category: "other", expiry_date: "2035-03-01", original_filename: "Teaching-Council-Register-Example.png" };
  const other = { ...scan, id: "other", category: "other", expiry_date: "2040-03-01" };
  const { certificates, documentIds } = certificateRecords([newer, other, scan], [profile]);
  assert.deepEqual(documentIds, new Set(["new", "scan"]));
  assert.equal(certificates.size, 1);
  assert.equal(certificates.get(teacher.id).expiry, newer.expiry_date);
  assert.equal(certificates.get(teacher.id).registration, "999999");
  assert.equal(certificateRecords([scan], [{ ...profile, notes: "Practising certificate expiry: 31 February 2032" }]).certificates.size, 0);
});

function setup() {
  const tables = { staff: [teacher], staff_documents: [scan], staff_qualifications: [profile], email_messages: [] };
  const db = { from(table) {
    return {
      data: tables[table],
      select() { return this; }, order() { return this; },
      eq(k, v) { this.data = this.data.filter(r => r[k] === v); return this; },
      in(k, values) { this.data = this.data.filter(r => values.includes(r[k])); return this; },
      not(k, op, v) { this.data = this.data.filter(r => r[k] !== v); return this; },
      maybeSingle() { return { data: this.data[0] }; },
      insert(row) {
        assert.equal(table, "email_messages");
        if (this.data.some(r => r.id === row.id)) return { error: { code: "23505" } };
        this.data.push(row);
        return { error: null };
      },
    };
  }};
  const admin = { id: "admin", role: "admin", active: true };
  const mocks = {
    "server-only": {},
    "next/cache": { revalidatePath() {} },
    "@/lib/data/pay-parity-email": { senderValues: async () => ({ sender_name: "Test Admin", sender_role: "Manager", centre_name: "Example Centre" }) },
    "@/lib/supabase/server": { createClient: () => db },
    "@/lib/data/profiles": { getCurrentProfile: async () => admin },
    "@/lib/utils": { ...load("@/lib/utils"), nzTodayDateString: () => today },
  };
  const { CERTIFICATE_KEY } = load("@/lib/certificates/constants", mocks);
  const service = load("@/lib/data/certificate-renewals", mocks);
  const row = {
    id: service.certificateDraftId(teacher.id, expiry), staff_id: teacher.id, reminder_event_date: expiry,
    recipient_email: teacher.email, template_key: CERTIFICATE_KEY, design: {}, attachments: [], status: "draft",
  };
  return { admin, tables, db, row, mocks, ...service, ...load("@/components/staff/certificate-renewals", mocks), ...load("@/lib/actions/certificate-renewals", mocks) };
}

test("prepare creates one teacher-only draft; a second request reopens it without overwriting edits", async () => {
  const { tables, prepareRenewal, renewalProblem } = setup();
  const endorser = { staffId: "two", name: "Taylor Example", registration: "123456", email: "taylor@example.org" };
  tables.staff.push({ id: endorser.staffId, full_name: endorser.name, email: endorser.email, status: "active" });
  tables.staff_qualifications.push({ ...profile, staff_id: endorser.staffId, notes: "Registration number: 123456\nPractising certificate expiry: 1 August 2033" });
  const input = { staffId: teacher.id, expiry, firstName: "Alex", endorser };
  const first = await prepareRenewal(input);
  assert.ok(first.id);
  const [draft] = tables.email_messages;
  assert.equal(draft.status, "draft");
  assert.equal(draft.recipient_email, teacher.email);
  assert.deepEqual(draft.attachments, []);
  assert.match(draft.body, /Taylor Example/);
  assert.match(draft.body, /Test Admin/);
  assert.equal(await renewalProblem([draft]), null);
  draft.subject = "Edited by management";
  assert.deepEqual(await prepareRenewal(input), first);
  assert.equal(tables.email_messages.length, 1);
  assert.equal(tables.email_messages[0].subject, "Edited by management");
});

test("a teacher cannot be their own endorser, including through manual entry", async () => {
  const { tables, prepareRenewal } = setup();
  for (const staffId of [teacher.id, "external"]) {
    const endorser = { staffId, email: teacher.email, name: teacher.full_name, registration: "999999" };
    const result = await prepareRenewal({ staffId: teacher.id, expiry, firstName: "Alex", endorser });
    assert.match(result.error, /different person/);
  }
  assert.equal(tables.email_messages.length, 0);
});

test("Send test delivers the renewal inline to the current admin only, with no PDF", async () => {
  const { admin, db, tables, mocks, prepareRenewal } = setup();
  const outbox = [];
  admin.email = "admin@example.org";
  tables.profiles = [admin];
  db.auth = { getUser: async () => ({ data: { user: admin } }) };
  mocks["@/lib/data/profiles"].managementOnly = async () => null;
  Object.assign(mocks, {
    "@/lib/actions/email": {}, "@/lib/data/email": {}, "@/lib/photos/usage": {}, "@/lib/data/pay-parity-letter": {},
    "@/lib/data/email-hub": { tokenValuesFor: async () => ({}) },
    "@/lib/email/template-email": { emailLogoUrl: () => "https://example.org/logo.png" },
    "@/lib/email/test-addresses": { getAuthorisedTestAddresses: async () => [admin.email, "manager@example.org", teacher.email] },
    "@/lib/email/resend-client": {
      getContactFromAddress: () => admin.email,
      getResendClient: () => ({ emails: { send: async message => { outbox.push(message); return { data: { id: "test" } }; } } }),
    },
  });
  const { sendDesignTest } = load("@/lib/actions/email-design", mocks);
  await prepareRenewal({ staffId: teacher.id, expiry, firstName: "Alex", endorser: null });
  const [draft] = tables.email_messages;
  const send = to => sendDesignTest({ to, design: draft.design, subject: draft.subject, previewText: draft.preview_text,
    as: { reminderKind: "certificate_renewal", staffId: teacher.id } });
  assert.equal((await send("manager@example.org")).success, false);
  assert.equal((await send(teacher.email)).success, false);
  assert.equal((await send(admin.email)).success, true);
  assert.equal(outbox.length, 1);
  assert.deepEqual(outbox[0].to, [admin.email]);
  assert.match(outbox[0].html, /banner-sunrise\.jpg/);
  assert.equal(outbox[0].attachments, undefined);
  assert.equal(draft.status, "draft");
});

test("Home includes expired and 60 days, not 61, and only offers the current email action", async () => {
  const { admin, tables, row, CertificateAlerts } = setup();
  for (const [id, date] of [["due", "2031-12-31"], ["later", "2032-03-02"]]) {
    tables.staff.push({ ...teacher, id });
    tables.staff_documents.push({ ...scan, id, staff_id: id, original_filename: "Practising-Certificate.png", expiry_date: date });
  }
  const home = async () => (await CertificateAlerts({})).props.items;
  assert.deepEqual((await home()).map(i => i.days), [-1, 60]);
  assert.equal((await home())[1].state, "ready");
  tables.email_messages.push(row);
  assert.equal((await home())[1].state, "draft");
  row.scheduled_for = "2032-01-05T00:00:00Z";
  assert.equal((await home())[1].state, "scheduled");
  row.status = "sent";
  assert.equal((await home())[1].state, "sent");
  admin.role = "kaiako";
  assert.deepEqual(await home(), []);
});

test("recheck holds stale, misdirected and attachment-bearing reminders, even in the scheduler", async () => {
  const { renewalProblem, row, db, tables, admin } = setup();
  assert.equal(await renewalProblem([row]), null);
  admin.active = false;
  assert.ok(await renewalProblem([row]));
  assert.equal(await renewalProblem([row], db), null);
  assert.ok(await renewalProblem([{ ...row, recipient_email: "wrong@example.org" }], db));
  assert.ok(await renewalProblem([{ ...row, attachments: [{ name: "unexpected.pdf" }] }], db));
  assert.ok(await renewalProblem([row, row], db));
  tables.staff_qualifications[0] = { ...profile, notes: "Practising certificate expiry: 2035-03-01" };
  assert.ok(await renewalProblem([row], db));
});

const sample = { firstName: "Alex", category: "Tūturu / Full 1", senderName: "Test Admin", senderRole: "Manager", centreName: "Example Centre", endorser: null };

test("the existing expiry determines funding even for early applications; late costs are never promised away", () => {
  const mocks = {};
  const { certificateDesign } = load("@/lib/email-design/certificate", mocks);
  const { designToText, renderDesignEmail } = load("@/lib/email-design/render", mocks);
  for (const [today, expiry, funded] of [
    ["2025-06-01", "2025-06-30", false], ["2025-07-01", "2025-07-01", true],
    ["2027-01-04", "2027-02-23", true], ["2028-06-30", "2028-06-30", true],
    ["2028-06-01", "2028-07-01", false], ["2028-07-01", "2028-07-14", false],
    ["2028-07-01", "2028-06-30", false], ["2027-03-01", "2027-02-27", false],
  ]) {
    const mail = certificateDesign({ ...sample, today, expiry });
    const html = renderDesignEmail(mail.design, { ...mail, logoUrl: "https://example.org/logo.png" });
    const text = designToText(mail.design);
    assert.match(html, /href="https:\/\/teachingcouncil\.nz\/[^"]+\/fees-and-levy-information"/);
    for (const body of [text, html]) {
      assert.equal(body.includes("your renewal is funded"), funded, today + " / " + expiry);
      assert.equal(body.includes("Renewal costs"), !funded);
      assert.match(body, /late fee/i);
      assert.doesNotMatch(body, /pay if prompted|506\.35|558\.72/);
    }
  }
});

test("refresh only the standard fee wording, preserving staff edits and approved legacy mail", () => {
  const { certificateDesign, refreshRenewalFees } = load("@/lib/email-design/certificate");
  const expiry = "2028-06-30";
  const { design } = certificateDesign({ ...sample, today: "2028-05-12", expiry });
  const legacy = { ...design, blocks: design.blocks.filter(b => b.id !== "cert-fees-funded").map(b =>
    b.id === "cert-step-3" ? { ...b, html: b.html.replace("Then submit your application.", "Submit and pay if prompted.") } : b) };
  legacy.blocks.find(b => b.id === "cert-intro").html = "<p>Custom greeting</p>";
  assert.equal(refreshRenewalFees(legacy, expiry, expiry, true), legacy);
  const updated = refreshRenewalFees(legacy, expiry, expiry);
  assert.match(JSON.stringify(updated), /Custom greeting/);
  assert.match(JSON.stringify(updated), /your renewal is funded/);
  assert.doesNotMatch(JSON.stringify(updated), /pay if prompted/);
  assert.equal(refreshRenewalFees(updated, expiry, expiry), updated);
  const later = refreshRenewalFees(updated, expiry, "2028-07-01");
  assert.doesNotMatch(JSON.stringify(later), /your renewal is funded/);
  assert.match(JSON.stringify(later), /Renewal costs/);
  assert.match(JSON.stringify(later), /Custom greeting/);
});

test("scheduled delivery checks the approved wording at midnight in New Zealand", async () => {
  const { mocks, row, tables, db, certificateDraftId, renewalProblem } = setup();
  Object.assign(mocks, { "@/lib/email/family-email": {}, "@/lib/email/resend-client": {}, "@/lib/photos/usage": {} });
  const { recheckBeforeSending } = load("@/lib/email/send-scheduled", mocks);
  const { certificateDesign } = load("@/lib/email-design/certificate", mocks);
  const expiry = "2028-06-30";
  tables.staff_qualifications[0] = { ...profile, notes: "Practising certificate expiry: " + expiry };
  const { design } = certificateDesign({ ...sample, expiry, today: "2028-06-03" });
  const draft = { ...row, id: certificateDraftId(teacher.id, expiry), design, reminder_event_date: expiry };
  assert.match(await renewalProblem([draft], undefined, "2028-07-01"), /funded renewal note/);
  const scheduled = { ...draft, design: {}, approved_at: "2028-06-03T00:00:00Z", scheduled_content: { subject: "Reminder", body: "Example", design } };
  const check = at => recheckBeforeSending(db, scheduled, [null], new Date(at));
  assert.equal(await check("2028-06-30T11:59:59Z"), null);
  assert.match(await check("2028-06-30T12:00:00Z"), /funded renewal note/);
});

test("editor round trip keeps the sunrise, expiry, endorser and working Council links", () => {
  const mocks = {};
  const { certificateDesign } = load("@/lib/email-design/certificate", mocks);
  const { normalizeDesign } = load("@/lib/email-design/model", mocks);
  const { renderDesignEmail, designToText, designProblems } = load("@/lib/email-design/render", mocks);
  const input = { firstName: "Alex", today, expiry, category: "Tūturu / Full 1", senderName: "Test Admin", senderRole: "Manager", centreName: "Example Centre",
    endorser: { name: "Sample Teacher", registration: "123456", email: "teacher@example.org" } };
  const mail = certificateDesign(input);
  const saved = normalizeDesign(JSON.parse(JSON.stringify(mail.design)));
  assert.deepEqual(designProblems(saved), []);
  const html = renderDesignEmail(saved, { ...mail, logoUrl: "https://example.org/logo.png" });
  assert.match(html, /banner-sunrise\.jpg/);
  assert.match(html, /href="mailto:teacher@example\.org"/);
  assert.match(html, /href="https:\/\/teachingcouncil\.nz\/en\/login"/);
  assert.match(html, /apply-to-renew-your-practising-certificate/);
  assert.match(designToText(saved), /1 March 2032/);
  assert.match(designToText(saved), /123456/);
  const provisional = certificateDesign({ ...input, category: "Tōmua / Provisional", endorser: null });
  assert.match(designToText(provisional.design), /mentor/);
  assert.doesNotMatch(JSON.stringify(provisional.design), /123456|teacher@example\.org/);
});
