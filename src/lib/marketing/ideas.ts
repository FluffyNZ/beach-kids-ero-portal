import { getNzPublicHolidaysInRange } from "@/lib/nz-public-holidays";
import { addDaysIso } from "@/lib/marketing/timezone";
import { nzDay } from "@/lib/marketing/format";

// Post ideas for Beach Kids, grouped the way families think about a
// centre. Two rules hold for every idea:
//
//  1. Nothing invents a fact. Dates come from the NZ public holiday list
//     or the closure dates entered in Marketing settings; everything else
//     starts with an EMPTY caption and a list of details to confirm.
//  2. Editorial guidance (the angle, suitable media, details to confirm)
//     is kept separate from the public caption. It's shown beside the
//     editor for any draft started from an idea, never written into the
//     caption itself.

export type IdeaGroup = "life" | "team" | "families" | "enrolments" | "events";

export const IDEA_GROUPS: { key: IdeaGroup; label: string; description: string }[] = [
  { key: "life", label: "Life at Beach Kids", description: "Everyday moments that show what the centre feels like." },
  { key: "team", label: "Meet the team", description: "The people families will get to know." },
  { key: "families", label: "Helping families understand the centre", description: "Answers to what new families usually wonder about." },
  { key: "enrolments", label: "Enquiries and enrolments", description: "For families thinking about a place." },
  { key: "events", label: "Events and notices", description: "Confirmed dates and closures." },
];

export type Idea = {
  key: string;
  group: IdeaGroup;
  title: string;
  /** Why this idea, in one line — shown on Overview. */
  why: string;
  angle: string;
  media: string;
  /** Details someone must confirm before the post is publish-ready. */
  needs: string[];
  /** Only confirmed facts — often empty. */
  startCaption: string;
  /** Internal title for the draft. */
  draftTitle: string;
  date: string | null;
  /** When set, the idea's action is a link (e.g. to settings) rather than a draft. */
  actionHref?: string;
  actionLabel?: string;
  /** Where the idea came from, e.g. a centre event on the Calendar. */
  source?: { label: string; href: string };
};

/** A public-facing centre event from the Calendar (events and closures
 * only — staff meetings, excursions and "other" are never passed in). */
export type IdeaCentreEvent = { id: string; title: string; category: "event" | "closure"; start_date: string; end_date: string };

export type IdeaInputs = {
  todayNz: string;
  christmasLastDay: string | null;
  reopeningDate: string | null;
  featuredStaff: { name: string; role: string | null } | null;
  /** suggestion_key values already used by a post. */
  usedKeys: Set<string>;
  dismissedKeys: Set<string>;
  centreEvents?: IdeaCentreEvent[];
  lookAheadDays?: number;
};

function evergreen(todayNz: string): Omit<Idea, "key">[] {
  const month = todayNz.slice(5, 7);
  const summer = ["11", "12", "01", "02", "03"].includes(month);
  const list: Omit<Idea, "key">[] = [
    {
      group: "life",
      title: "A moment from this week",
      why: "Real moments from the rooms build trust with local families.",
      angle: "One small, real moment from a room this week, and what the children were exploring or learning.",
      media: "A photo where every child shown has “Images on Facebook” permission, or one without faces (hands, artwork, the activity itself).",
      needs: ["Which room and what happened, from the teacher involved", "Who's in the photo, so permissions can be checked"],
      startCaption: "",
      draftTitle: "A moment from this week",
      date: null,
    },
    {
      group: "life",
      title: "The learning behind the play",
      why: "Shows parents the thinking behind everyday play.",
      angle: "Pick one activity and explain, in plain words, what children learn from it.",
      media: "A close-up of the activity or children's artwork, without faces.",
      needs: ["The activity and its learning focus, as described by the teacher"],
      startCaption: "",
      draftTitle: "The learning behind the play",
      date: null,
    },
    {
      group: "life",
      title: "Our outdoor space",
      why: "Families like to see where their child will play.",
      angle: "Show part of the playground or garden and what children do there.",
      media: "A photo of the outdoor area with no children in it.",
      needs: ["A current photo of the space"],
      startCaption: "",
      draftTitle: "Our outdoor space",
      date: null,
    },
    {
      group: "families",
      title: summer ? "How we keep tamariki sun-safe" : "What to pack for the day",
      why: summer ? "Sun safety matters to families over the warmer months." : "A practical answer new families often look for.",
      angle: summer
        ? "Explain the centre's sun-safety routine: sunblock, hats and shade."
        : "List what children need to bring each day.",
      media: summer ? "A photo of hats on hooks or the shade area, without faces." : "A photo of a packed bag or labelled items, without faces.",
      needs: summer ? ["The centre's approved sun-safety wording or policy"] : ["The centre's current packing list"],
      startCaption: "",
      draftTitle: summer ? "Sun safety at Beach Kids" : "What to pack",
      date: null,
    },
    {
      group: "families",
      title: "How settling in works",
      why: "Helps families picture their child's first weeks.",
      angle: "Walk through how a new child is welcomed and settled.",
      media: "A photo of the entrance, a cubby or a welcoming space, without faces.",
      needs: ["The centre's settling-in approach, as approved by the manager"],
      startCaption: "",
      draftTitle: "How settling in works",
      date: null,
    },
    {
      group: "families",
      title: "A day at Beach Kids",
      why: "Gives families a feel for the daily rhythm.",
      angle: "Outline the shape of a day: arrival, play, kai, rest and home time.",
      media: "Two or three photos of spaces used during the day, without identifiable children.",
      needs: ["The daily routine and times, from the centre's own information"],
      startCaption: "",
      draftTitle: "A day at Beach Kids",
      date: null,
    },
    {
      group: "enrolments",
      title: "Places available",
      why: "Lets local families know when there's room.",
      angle: "Say which age group has space and how to get in touch.",
      media: "A photo of the room or its resources, without identifiable children.",
      needs: ["Which rooms or ages have space, and from when — confirm with the manager first", "How families should get in touch (phone or email)"],
      startCaption: "",
      draftTitle: "Places available",
      date: null,
    },
    {
      group: "enrolments",
      title: "Come and visit",
      why: "Invites families to see the centre for themselves.",
      angle: "Invite families to arrange a visit and say how to book one.",
      media: "A welcoming photo of the entrance or a room, without faces.",
      needs: ["How families should arrange a visit (phone or email) — there's no online visit form yet"],
      startCaption: "",
      draftTitle: "Come and visit",
      date: null,
    },
  ];
  return list;
}

/** Every idea that applies today, minus ones already used or dismissed. */
export function buildIdeas(inputs: IdeaInputs): Idea[] {
  const { todayNz } = inputs;
  const monthKey = todayNz.slice(0, 7);
  const ideas: Idea[] = [];
  const add = (idea: Idea) => {
    if (inputs.usedKeys.has(idea.key) || inputs.dismissedKeys.has(idea.key)) return;
    ideas.push(idea);
  };

  const year = (inputs.christmasLastDay ?? inputs.reopeningDate ?? todayNz).slice(0, 4);
  const christmasSeason = todayNz.slice(5) >= "10-15" || todayNz.slice(5) <= "01-10";
  if (inputs.christmasLastDay && inputs.reopeningDate) {
    add({
      key: `christmas_closure:${year}`,
      group: "events",
      title: "Christmas closure dates",
      why: "Families plan their summer around the closure.",
      angle: "Share the last day before the break and the reopening date.",
      media: "A festive graphic or a photo without children.",
      needs: ["Anything else families should know before the break"],
      startCaption: `Our last day before the Christmas break is ${nzDay(inputs.christmasLastDay)}, and we reopen on ${nzDay(inputs.reopeningDate)}.`,
      draftTitle: "Christmas closure",
      date: inputs.christmasLastDay,
    });
    add({
      key: `christmas_reopening:${inputs.reopeningDate.slice(0, 4)}`,
      group: "events",
      title: "Welcome back after the break",
      why: "A reminder just before the centre reopens.",
      angle: "Welcome families back and confirm the reopening date.",
      media: "A photo of the centre ready for the new year, without children.",
      needs: ["Anything new for families when they return"],
      startCaption: `We reopen on ${nzDay(inputs.reopeningDate)}.`,
      draftTitle: "Reopening after the break",
      date: inputs.reopeningDate,
    });
  } else if (christmasSeason) {
    ideas.push({
      key: `setup:christmas_dates:${year}`,
      group: "events",
      title: "Add your Christmas closure dates",
      why: "Closure and reopening posts can't be written until the dates are confirmed.",
      angle: "Enter the last day open and the reopening date, then start the closure post.",
      media: "—",
      needs: ["The last day open before Christmas", "The reopening date"],
      startCaption: "",
      draftTitle: "",
      date: null,
      actionHref: "/marketing/settings#centre-dates",
      actionLabel: "Add dates",
    });
  }

  // Centre events from the Calendar — suggestions only. A draft is created
  // only when someone chooses "Start draft"; nothing is ever posted from here.
  const lookAhead = inputs.lookAheadDays ?? 45;
  const horizon = addDaysIso(todayNz, lookAhead);
  const events = (inputs.centreEvents ?? []).filter((e) => e.start_date >= todayNz && e.start_date < horizon);
  for (const e of events) {
    const when = e.end_date > e.start_date ? `${nzDay(e.start_date)} – ${nzDay(e.end_date)}` : nzDay(e.start_date);
    const closure = e.category === "closure";
    add({
      key: `centre_event:${e.id}`,
      group: "events",
      title: `${e.title} — ${when}`,
      why: `From the Calendar: ${closure ? "the centre is closed" : "a centre event"} on ${when}.`,
      angle: closure ? "Let families know the centre will be closed, and when it reopens." : "Let families know what's happening and whether they're invited.",
      media: closure ? "A simple graphic or a photo without children." : "A photo from a past event where every child shown has “Images on Facebook” permission, or a simple graphic.",
      needs: closure
        ? ["Check the closure dates on the Calendar are final", "Anything families need to arrange"]
        : ["Check the event details on the Calendar are final and OK to share publicly", "What families need to know: time, who's welcome, what to bring"],
      startCaption: closure
        ? e.end_date > e.start_date
          ? `Beach Kids will be closed from ${nzDay(e.start_date)} to ${nzDay(e.end_date)}.`
          : `Beach Kids will be closed on ${nzDay(e.start_date)}.`
        : "",
      draftTitle: e.title,
      date: e.start_date,
      source: { label: "Calendar", href: `/calendar?date=${e.start_date}&open=ce:${e.id}` },
    });
  }

  // Public holidays — real dates only. A holiday already covered by a
  // centre closure on the Calendar isn't suggested twice.
  const closedDays = (h: string) => events.some((e) => e.category === "closure" && e.start_date <= h && e.end_date >= h);
  for (const h of getNzPublicHolidaysInRange(todayNz, horizon).filter((x) => !closedDays(x.date))) {
    add({
      key: `public_holiday:${h.date}`,
      group: "events",
      title: `${h.name} — ${nzDay(h.date)}`,
      why: `${h.name} is a public holiday. Families will want to know if the centre is open.`,
      angle: "Let families know whether Beach Kids is open or closed that day.",
      media: "A simple graphic or a photo without children.",
      needs: [`Whether Beach Kids is open or closed on ${nzDay(h.date)}`],
      startCaption: `${nzDay(h.date)} is ${h.name}.`,
      draftTitle: `${h.name} notice`,
      date: h.date,
    });
  }

  // Meet the team — a real, active staff member; their agreement first.
  const staff = inputs.featuredStaff;
  add({
    key: `staff_intro:${monthKey}`,
    group: "team",
    title: staff ? `Meet ${staff.name}` : "Introduce a team member",
    why: "Families want to know who'll be caring for their child.",
    angle: staff
      ? `Introduce ${staff.name}${staff.role ? ` (${staff.role})` : ""}: what they love about working with tamariki, in their own words.`
      : "Introduce one teacher: what they love about working with tamariki, in their own words.",
    media: "A photo of the team member they're happy to share.",
    needs: [staff ? `${staff.name}'s agreement to be featured` : "Which team member, and their agreement to be featured", "A few lines in their own words"],
    startCaption: "",
    draftTitle: staff ? `Meet ${staff.name}` : "Meet the team",
    date: null,
  });

  for (const e of evergreen(todayNz)) {
    add({ ...e, key: `idea:${e.draftTitle.toLowerCase().replace(/[^a-z0-9]+/g, "_")}:${monthKey}` });
  }

  return ideas;
}

/** Look up the guidance for a draft started from an idea (by its key). */
export function ideaForKey(key: string | null, inputs: Omit<IdeaInputs, "usedKeys" | "dismissedKeys">): Idea | null {
  if (!key) return null;
  const all = buildIdeas({ ...inputs, usedKeys: new Set<string>(), dismissedKeys: new Set<string>(), lookAheadDays: 400 });
  const found = all.find((i) => i.key === key);
  if (found) return found;
  // Past public holidays drop out of the look-ahead; rebuild from the key.
  const m = key.match(/^public_holiday:(\d{4}-\d{2}-\d{2})$/);
  if (m) {
    const h = getNzPublicHolidaysInRange(m[1], addDaysIso(m[1], 1))[0];
    if (h) {
      return {
        key,
        group: "events",
        title: `${h.name} — ${nzDay(h.date)}`,
        why: "",
        angle: "Let families know whether Beach Kids is open or closed that day.",
        media: "A simple graphic or a photo without children.",
        needs: [`Whether Beach Kids is open or closed on ${nzDay(h.date)}`],
        startCaption: "",
        draftTitle: `${h.name} notice`,
        date: h.date,
      };
    }
  }
  return null;
}

/** Three ideas for Overview: dated events first, then a mix of groups. */
export function pickSuggestions(ideas: Idea[], count = 3): Idea[] {
  const dated = ideas.filter((i) => i.date || i.actionHref).sort((a, b) => (a.date ?? "0").localeCompare(b.date ?? "0"));
  const rest = ideas.filter((i) => !i.date && !i.actionHref);
  const picked: Idea[] = dated.slice(0, 1);
  const order: IdeaGroup[] = ["enrolments", "life", "team", "families"];
  for (const g of order) {
    if (picked.length >= count) break;
    const next = rest.find((i) => i.group === g && !picked.includes(i));
    if (next) picked.push(next);
  }
  for (const i of [...dated, ...rest]) {
    if (picked.length >= count) break;
    if (!picked.includes(i)) picked.push(i);
  }
  return picked.slice(0, count);
}
