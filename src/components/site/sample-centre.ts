// Fictional sample centre for the public homepage's product preview.
// Every name, room and number here is made up. Nothing in this file is
// read from, or written to, Earlydesk's database — the public pages never
// load real centre, staff or child data.

export type SampleRoom = { id: string; name: string; ages: string; booked: number };

export const SAMPLE_CENTRE_NAME = "Sample Centre";
export const SAMPLE_DATE_LABEL = "Thursday 12 March";

export const SAMPLE_ROOMS: SampleRoom[] = [
  { id: "piwakawaka", name: "Pīwakawaka", ages: "Under 2s", booked: 10 },
  { id: "tui", name: "Tūī", ages: "2 to 3 years", booked: 14 },
  { id: "kereru", name: "Kererū", ages: "3 to 5 years", booked: 22 },
];

export type SampleShift = {
  staff: string;
  roomId: string;
  start: string; // display time, e.g. "7:30am"
  end: string;
  coveringFor?: string;
};

/** Today's shifts (Thursday). Grace is on annual leave; Hemi covers Tūī. */
export const TODAY_SHIFTS: SampleShift[] = [
  { staff: "Aroha", roomId: "piwakawaka", start: "7:30am", end: "3:30pm" },
  { staff: "Lily", roomId: "piwakawaka", start: "9:00am", end: "5:30pm" },
  { staff: "Mei", roomId: "piwakawaka", start: "8:00am", end: "4:00pm" },
  { staff: "Hemi", roomId: "tui", start: "7:30am", end: "3:30pm", coveringFor: "Grace" },
  { staff: "Ben", roomId: "tui", start: "9:30am", end: "5:30pm" },
  { staff: "Sophie", roomId: "kereru", start: "7:30am", end: "3:30pm" },
  { staff: "Tama", roomId: "kereru", start: "8:30am", end: "4:30pm" },
  { staff: "Ana", roomId: "kereru", start: "9:00am", end: "5:30pm" },
  { staff: "Jess", roomId: "kereru", start: "10:00am", end: "2:00pm" },
];

export const TODAY_AWAY = [{ staff: "Grace", reason: "Annual leave", roomId: "tui" }];

export const WEEK_DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri"] as const;
export type WeekDay = (typeof WEEK_DAYS)[number];

/** A simple fictional week: who is in each room, each day. */
export const WEEK_ROSTER: Record<WeekDay, SampleShift[]> = {
  Mon: [
    { staff: "Aroha", roomId: "piwakawaka", start: "7:30am", end: "3:30pm" },
    { staff: "Lily", roomId: "piwakawaka", start: "9:00am", end: "5:30pm" },
    { staff: "Grace", roomId: "tui", start: "7:30am", end: "3:30pm" },
    { staff: "Ben", roomId: "tui", start: "9:30am", end: "5:30pm" },
    { staff: "Sophie", roomId: "kereru", start: "7:30am", end: "3:30pm" },
    { staff: "Tama", roomId: "kereru", start: "8:30am", end: "4:30pm" },
    { staff: "Ana", roomId: "kereru", start: "9:00am", end: "5:30pm" },
  ],
  Tue: [
    { staff: "Aroha", roomId: "piwakawaka", start: "7:30am", end: "3:30pm" },
    { staff: "Mei", roomId: "piwakawaka", start: "9:00am", end: "5:30pm" },
    { staff: "Grace", roomId: "tui", start: "7:30am", end: "3:30pm" },
    { staff: "Ben", roomId: "tui", start: "9:30am", end: "5:30pm" },
    { staff: "Sophie", roomId: "kereru", start: "7:30am", end: "3:30pm" },
    { staff: "Hemi", roomId: "kereru", start: "8:30am", end: "4:30pm" },
    { staff: "Ana", roomId: "kereru", start: "9:00am", end: "5:30pm" },
  ],
  Wed: [
    { staff: "Lily", roomId: "piwakawaka", start: "7:30am", end: "3:30pm" },
    { staff: "Mei", roomId: "piwakawaka", start: "9:00am", end: "5:30pm" },
    { staff: "Grace", roomId: "tui", start: "7:30am", end: "3:30pm" },
    { staff: "Hemi", roomId: "tui", start: "9:30am", end: "5:30pm" },
    { staff: "Sophie", roomId: "kereru", start: "7:30am", end: "3:30pm" },
    { staff: "Tama", roomId: "kereru", start: "8:30am", end: "4:30pm" },
    { staff: "Ana", roomId: "kereru", start: "9:00am", end: "5:30pm" },
  ],
  Thu: TODAY_SHIFTS,
  Fri: [
    { staff: "Aroha", roomId: "piwakawaka", start: "7:30am", end: "3:30pm" },
    { staff: "Lily", roomId: "piwakawaka", start: "9:00am", end: "5:30pm" },
    { staff: "Grace", roomId: "tui", start: "7:30am", end: "3:30pm" },
    { staff: "Ben", roomId: "tui", start: "9:30am", end: "5:30pm" },
    { staff: "Sophie", roomId: "kereru", start: "7:30am", end: "1:00pm" },
    { staff: "Tama", roomId: "kereru", start: "8:30am", end: "4:30pm" },
  ],
};

/** Friday afternoon gap in Kererū: Sophie leaves at 1pm for training. */
export const FRIDAY_GAP = {
  day: "Fri" as WeekDay,
  roomId: "kereru",
  start: "1:00pm",
  end: "5:30pm",
  reason: "Sophie is at a first aid course from 1pm",
};

export type CoverOption = { staff: string; state: "available" | "check" | "blocked"; note: string };

export const FRIDAY_COVER_OPTIONS: CoverOption[] = [
  { staff: "Hemi", state: "available", note: "Not rostered on Friday" },
  { staff: "Jess", state: "available", note: "Reliever · available Fridays" },
  { staff: "Ben", state: "check", note: "Already in Tūī until 5:30pm" },
  { staff: "Mei", state: "blocked", note: "On annual leave" },
];

export type CheckItem = { id: string; label: string; done: boolean };
export type SampleRoomCheck = {
  roomId: string;
  state: "signed_off" | "saved" | "not_recorded";
  by?: string;
  time?: string;
  items: CheckItem[];
};

export const ROOM_CHECKS: SampleRoomCheck[] = [
  {
    roomId: "piwakawaka",
    state: "signed_off",
    by: "Aroha",
    time: "7:48am",
    items: [
      { id: "p1", label: "Gates and doors latch properly", done: true },
      { id: "p2", label: "Floor clear of small objects", done: true },
      { id: "p3", label: "Cots and bedding checked", done: true },
      { id: "p4", label: "Nappy change area clean and stocked", done: true },
    ],
  },
  {
    roomId: "tui",
    state: "signed_off",
    by: "Hemi",
    time: "7:55am",
    items: [
      { id: "t1", label: "Gates and doors latch properly", done: true },
      { id: "t2", label: "Outdoor area swept", done: true },
      { id: "t3", label: "Climbing frame checked", done: true },
      { id: "t4", label: "Cleaning products locked away", done: true },
    ],
  },
  {
    roomId: "kereru",
    state: "saved",
    by: "Tama",
    time: "8:40am",
    items: [
      { id: "k1", label: "Gates and doors latch properly", done: true },
      { id: "k2", label: "Fence line checked", done: true },
      { id: "k3", label: "Sandpit raked and checked", done: false },
      { id: "k4", label: "Water trough emptied overnight", done: false },
      { id: "k5", label: "Cleaning products locked away", done: true },
    ],
  },
];

export type OrderItem = { id: string; name: string; qty: string; roomId: string | null; addedBy: string };

export const NEXT_ORDER_DAY = "Monday";

export const ORDER_ITEMS: OrderItem[] = [
  { id: "o1", name: "Nappies, size 4", qty: "2 packs", roomId: "piwakawaka", addedBy: "Lily" },
  { id: "o2", name: "Paper towels", qty: "1 carton", roomId: "kereru", addedBy: "Ana" },
  { id: "o3", name: "Glue sticks", qty: "12", roomId: "tui", addedBy: "Ben" },
  { id: "o4", name: "Sunscreen, 1 litre", qty: "2 bottles", roomId: null, addedBy: "Sophie" },
];

export const QUICK_ADD = [
  { name: "Disposable gloves, medium", short: "Gloves", qty: "1 box" },
  { name: "Baby wipes", short: "Wipes", qty: "1 pack" },
  { name: "Tissues", short: "Tissues", qty: "1 box" },
];

export const roomName = (id: string | null) => (id ? SAMPLE_ROOMS.find((r) => r.id === id)?.name ?? "" : "Whole centre");
