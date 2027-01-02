// Starters for the monthly staff update, and the proposed 2027 plan. These are
// prompts for a person to finish: anything in [square brackets] has to be
// filled in before an update can be approved, so nothing invented goes out.
import type { Section } from "./types";

export type Starter = { key: string; section: Section; label: string; hint: string; title: string; body: string };

export const STARTERS: Starter[] = [
  { key: "room-idea", section: "extra", label: "From one room to another", hint: "A small idea another kaiako could borrow tomorrow.", title: "From one room to another", body: "[Room] has been [what they've been trying]. What's one thing you could borrow this week?" },
  { key: "whanau-question", section: "extra", label: "A question from whānau", hint: "Help everyone give a consistent answer.", title: "A question from whānau", body: "“[The question]” Here's how we answer it: [the answer]." },
  { key: "learning", section: "extra", label: "Learning worth noticing", hint: "Connect Te Whāriki or your internal evaluation to the day.", title: "Learning worth noticing", body: "This week, notice one moment when [what to look for]. What helped? Bring one example per room to our next hui." },
  { key: "professional", section: "extra", label: "Professional learning", hint: "One course, reading or visit.", title: "Professional learning", body: "[What it is, when it is, and how to join in]." },
  { key: "te-reo", section: "extra", label: "Te reo Māori", hint: "One phrase to use this month. Check it with someone who knows.", title: "Te reo Māori this month", body: "[The phrase and what it means]. Try it at [when in the day]." },
  { key: "wellbeing", section: "extra", label: "Wellbeing", hint: "One practical thing that helps the team.", title: "Looking after ourselves", body: "[Something practical, such as who to talk to or how breaks are covered]." },
  { key: "safety", section: "extra", label: "Health and safety", hint: "For reminders only. Anything urgent goes out straight away.", title: "Health and safety", body: "[What to check, where, and who to tell]." },
  { key: "drill", section: "extra", label: "Upcoming drill", hint: "What to read before the next practice.", title: "Our next drill", body: "We'll practise [which drill] this month. Before then, check [what to check]. What would a reliever need to know?" },
  { key: "resource", section: "extra", label: "Help for the week ahead", hint: "One practical resource.", title: "Help for the week ahead", body: "[What it is and where to find it]." },
  { key: "milestone", section: "thanks", label: "Staff milestone", hint: "Ask them first.", title: "A milestone to celebrate", body: "[Who and what, in words they're happy with]." },
  { key: "earlydesk", section: "extra", label: "Earlydesk tip", hint: "One thing that saves time.", title: "An Earlydesk tip", body: "[One thing that saves time, and where to find it.]" },
  { key: "say", section: "extra", label: "Have your say", hint: "One simple question with a private reply.", title: "Have your say", body: "[One question]? Reply privately from your own page, using the link below." },
  { key: "thanks", section: "thanks", label: "A thank-you others can use", hint: "A specific action and the difference it made.", title: "Thank you", body: "Thanks to [who] for [what they did]. [The difference it made]." },
  { key: "need", section: "need", label: "A change to know about", hint: "What starts when, who it affects, what to do.", title: "", body: "From [date], [what changes]. [What to do differently]." },
  { key: "reading-time", section: "need", label: "Time to read the review", hint: "Say when people can do it.", title: "", body: "We'll make time during your shift to read the draft. You can leave a suggestion or ask for a private kōrero. If you're away, let us know." },
  { key: "date", section: "date", label: "A date just for staff", hint: "Doesn't change the main calendar.", title: "", body: "" },
];

/** One optional extra a month, a different one each time. */
export const rotatingStarter = (month: string): Starter => {
  const extras = STARTERS.filter((s) => s.section === "extra");
  return extras[(Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1) % extras.length];
};

export type PlanMonth = { month: string; opens: string; due: string; focus: string; ask: string; decision?: string; check?: string };
/** The proposed 2027 plan. Suggestions only: nothing here is booked. */
export const PLAN_2027: PlanMonth[] = [
  { month: "2027-01-01", opens: "2027-01-11", due: "2027-01-25", focus: "Safe adults and handovers", ask: "At the 2.45 pm move, how would a reliever know what still needs following up before pick-up?", decision: "2027-01-28", check: "2027-02-15" },
  { month: "2027-02-01", opens: "2027-02-09", due: "2027-02-23", focus: "Sleep, health and first aid", ask: "If a break starts halfway through a routine, what does the next kaiako need to know?" },
  { month: "2027-03-01", opens: "2027-03-02", due: "2027-03-16", focus: "Protection and guidance", ask: "Could someone new find the right contact if their usual lead was unavailable or involved?" },
  { month: "2027-04-01", opens: "2027-04-06", due: "2027-04-20", focus: "Kai and hygiene", ask: "As the group moves on, who stays with the last child eating? How does everyone know?" },
  { month: "2027-05-01", opens: "2027-05-04", due: "2027-05-18", focus: "Hazards and premises", ask: "Which part of our space looks fine at opening but needs another look when it's busy?" },
  { month: "2027-06-01", opens: "2027-06-01", due: "2027-06-15", focus: "Enrolment and complaints", ask: "Could whānau easily find who to speak to if they wanted to raise a concern privately?" },
  { month: "2027-07-01", opens: "2027-07-06", due: "2027-07-20", focus: "Emergencies and outings", ask: "What did the last practice run show us that we would miss by reading the plan alone?" },
  { month: "2027-08-01", opens: "2027-08-03", due: "2027-08-17", focus: "Privacy and professional practice", ask: "Where could a private conversation be overheard during drop-off or pick-up?" },
  { month: "2027-09-01", opens: "2027-09-07", due: "2027-09-21", focus: "Learning and whānau", ask: "What is one example of a whānau idea changing what we planned for tamariki?" },
  { month: "2027-10-01", opens: "2027-10-05", due: "2027-10-19", focus: "Fair employment processes", ask: "Could a new team member find out how to raise a work concern in confidence?" },
  { month: "2027-11-01", opens: "2027-11-02", due: "2027-11-16", focus: "Operations and planning", ask: "Which admin task takes time twice, and what could we safely stop duplicating?" },
  { month: "2027-12-01", opens: "2027-12-01", due: "2027-12-08", focus: "Holiday cover and follow-up", ask: "Who will cover open tasks over the break? Walk a reliever through one of them." },
];

/** Occasions a centre may want to plan for. A date is only filled in where it's
 * settled by rule; the rest have to be looked up and confirmed each year. */
export const OCCASION_IDEAS: Array<{ title: string; dates?: Record<string, string>; where: string; url?: string; invitation: string }> = [
  { title: "Lunar New Year", dates: { "2027": "2027-02-06", "2028": "2028-01-26" }, where: "A published lunar calendar", invitation: "Invite whānau who celebrate to share a favourite greeting or tradition if they'd like to." },
  { title: "Matariki", dates: { "2027": "2027-06-25", "2028": "2028-07-14" }, where: "NZ public holidays", url: "https://www.govt.nz/browse/work/public-holidays-and-work/public-holidays-and-anniversary-dates/", invitation: "Ask whānau and local iwi how they'd like Matariki to be shared with our tamariki." },
  { title: "Te Wiki o te Reo Māori", where: "Te Taura Whiri i te Reo Māori", invitation: "Invite whānau to share a word or waiata they use at home." },
  { title: "Diwali", where: "A published calendar or a whānau who celebrates", invitation: "Invite whānau who celebrate to share something if they'd like to." },
  { title: "A Pacific language week", where: "Ministry for Pacific Peoples", invitation: "Invite whānau to share a greeting we can use all week." },
  { title: "Eid al-Fitr", where: "A published calendar, confirmed by moon sighting", invitation: "Invite whānau who celebrate to share something if they'd like to." },
];
