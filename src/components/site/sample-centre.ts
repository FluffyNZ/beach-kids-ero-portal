// Fictional sample centre for the public homepage. Every name, room,
// amount and date here is made up. Nothing in this file is read from, or
// written to, Earlydesk's database — the public pages never load real
// centre, staff, child or family data.

export const SAMPLE_CENTRE = "Sample Centre";
export const SAMPLE_DATE = "Thursday 12 March";

export const ROOMS = [
  { id: "piwakawaka", name: "Pīwakawaka", ages: "Under 2s", booked: 10, ratio: 5 },
  { id: "tui", name: "Tūī", ages: "2 to 3 years", booked: 14, ratio: 10 },
  { id: "kereru", name: "Kererū", ages: "3 to 5 years", booked: 22, ratio: 10 },
] as const;
export type RoomId = (typeof ROOMS)[number]["id"];
export const roomById = (id: RoomId) => ROOMS.find((r) => r.id === id)!;
/** Adults needed for a room: under 2s 1:5, over 2s 1:10 (all-day services). */
export const adultsNeeded = (id: RoomId) => {
  const r = roomById(id);
  return Math.ceil(r.booked / r.ratio);
};

/* ----------------------------- Children ----------------------------- */

export const CHILD = {
  name: "Ava T.",
  room: "Kererū",
  age: "3 years 8 months",
  bookings: [
    { day: "Monday", hours: "8:00am – 4:00pm" },
    { day: "Tuesday", hours: "8:00am – 4:00pm" },
    { day: "Wednesday", hours: "8:00am – 4:00pm" },
  ],
  funding: "20 Hours ECE",
  contacts: [
    { name: "Hannah T.", role: "Mum · primary caregiver", pickup: true, emergency: true },
    { name: "Sam T.", role: "Dad", pickup: true, emergency: true },
    { name: "Ruth M.", role: "Nana", pickup: true, emergency: false },
  ],
  health: {
    allergies: [{ name: "Kiwifruit", detail: "Mild: itchy rash around the mouth. Wash hands and face, then let whānau know." }],
    medical: "No ongoing medical conditions recorded.",
    doctor: "Sample Medical Centre",
  },
  permissions: [
    { id: "walks", label: "Walks and outings", answer: true, note: "Signed by Hannah T., 2 February" },
    { id: "photos", label: "Photos in learning stories", answer: true, note: "Signed by Hannah T., 2 February" },
    { id: "sunscreen", label: "Sunscreen applied by kaiako", answer: true, note: "Own sunscreen in her bag. Reapply after lunch." },
    { id: "facepaint", label: "Face paint", answer: false, note: "Whānau prefer not" },
  ],
  invoices: [
    { ref: "INV-0142", week: "Week of 9 March", amount: "$146.00", status: "Paid" },
    { ref: "INV-0131", week: "Week of 2 March", amount: "$146.00", status: "Paid" },
  ],
};

export const SUNBLOCK_CHART = [
  { child: "Ava T.", instructions: "Own sunscreen in her bag. Reapply after lunch." },
  { child: "Billy K.", instructions: "Centre sunscreen. Avoid around eyes." },
  { child: "Isla W.", instructions: "Sensitive skin: own SPF 50 only." },
  { child: "Nikau P.", instructions: "Centre sunscreen." },
  { child: "Zoe L.", instructions: "No sunscreen (whānau apply at home). Hat and shade." },
];

/* ------------------------------- Staff ------------------------------- */

export const TUI_COVER_OPTIONS = [
  { name: "Hemi", state: "available" as const, note: "Reliever · free all day" },
  { name: "Jess", state: "available" as const, note: "Not rostered Thursday" },
  { name: "Tama", state: "check" as const, note: "Rostered in Kererū until 4:30pm" },
  { name: "Mei", state: "blocked" as const, note: "On annual leave" },
];

export const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri"] as const;
export const WEEK_STAFF = [
  { name: "Aroha", room: "Pīwakawaka", days: ["7:30–3:30", "7:30–3:30", "", "7:30–3:30", "7:30–3:30"] },
  { name: "Grace", room: "Tūī", days: ["7:30–3:30", "7:30–3:30", "7:30–3:30", "Sick leave", "7:30–3:30"] },
  { name: "Ben", room: "Tūī", days: ["8:30–5:00", "8:30–5:00", "8:30–5:00", "8:30–5:00", ""] },
  { name: "Sophie", room: "Kererū", days: ["7:30–3:30", "", "7:30–3:30", "7:30–3:30", "7:30–1:00"] },
  { name: "Mei", room: "Pīwakawaka", days: ["Annual leave", "Annual leave", "Annual leave", "Annual leave", "Annual leave"] },
];

/* ------------------------------- Fees -------------------------------- */

export const FAMILY = "Thompson whānau";
export const INVOICE_LINES = [
  { label: "Ava · 24 hours attended", amount: "" },
  { label: "20 Hours ECE · 18 hours funded", amount: "$0.00", note: "Funded hours aren't charged" },
  { label: "6 hours at $11.00", amount: "$66.00" },
  { label: "Leo · 16 hours attended at $12.50", amount: "$200.00" },
  { label: "WINZ Childcare Subsidy (Leo)", amount: "−$120.00", note: "Paid to the centre by WINZ" },
];
export const INVOICE_TOTAL = "$146.00";

/* ---------------------------- Operations ----------------------------- */

export const OPS_MORE = [
  { id: "hazards", label: "Hazards", body: "A hazard register with risk levels, owners and review dates." },
  { id: "accidents", label: "Accidents & illness", body: "Record what happened, who was told and any follow-up." },
  { id: "drills", label: "Emergency drills", body: "Log fire, earthquake and lockdown drills and what you learned." },
  { id: "policies", label: "Policies", body: "Keep policies in one place with review dates." },
  { id: "ero", label: "ERO checklist", body: "Work through the licensing criteria and attach evidence as you go." },
  { id: "tasks", label: "Tasks", body: "Quick jobs with an owner and a due date." },
  { id: "calendar", label: "Calendar", body: "Centre events, closures and reviews on one calendar." },
  { id: "stocktakes", label: "Stocktakes", body: "Count what's on the shelf and see what's running low." },
  { id: "suppliers", label: "Suppliers", body: "Supplier details and the products you order from them." },
];

/* --------------------------- Communication --------------------------- */

export const ENQUIRY = {
  from: "Jordan P.",
  received: "Today, 9:14am",
  subject: "Spaces for a 2-year-old from May?",
  body: "Kia ora, we're moving to the area in May and are looking for three days a week for our son, who'll be 2½. Do you have space in your 2 to 3s room, and could we visit?",
};
export const TEMPLATES = [
  {
    id: "visit",
    name: "Enquiry reply: come and visit",
    body: "Kia ora Jordan,\n\nThanks for getting in touch. We'd love to show you around Tūī, our 2 to 3s room. Visits work best between 9:30 and 11am, Monday to Thursday. Let us know a day that suits and we'll have someone ready to meet you.\n\nNgā mihi,\nSample Centre",
  },
  {
    id: "waitlist",
    name: "Enquiry reply: waitlist",
    body: "Kia ora Jordan,\n\nThanks for getting in touch. Tūī is full for May at the moment, but we can add your son to our waitlist and let you know as soon as a space opens.\n\nNgā mihi,\nSample Centre",
  },
];

export const PLANNER = [
  { day: "Mon", title: "Autumn open morning", status: "Ready" as const },
  { day: "Wed", title: "Sandpit science in Kererū", status: "Draft" as const },
  { day: "Thu", title: "Meet our new cook", status: "Idea" as const },
  { day: "Fri", title: "Winter enrolments", status: "Draft" as const },
];
