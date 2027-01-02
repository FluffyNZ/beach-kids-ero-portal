// Shapes returned by the su_ functions (migration 0167). Dates are NZ
// calendar dates ("YYYY-MM-DD"); times of day are NZ wall-clock times.

export type Section = "need" | "date" | "outcome" | "thanks" | "extra";
export type Named = { id: string; name: string };

export type UpdateEdition = {
  id: string; kind: "monthly" | "correction"; month: string; title: string; subject: string; preheader: string; greeting: string; intro: string;
  signoff: string; signoffNames: string; replyLead: Named | null; remindDays: number | null;
};
export type CopyRound = {
  id: string; policyId: string; versionId: string; policyTitle: string; version: number; purpose: "draft_review" | "approved_read"; heading: string; scenario: string; question: string; about: string;
  changeSummary: string; opensOn: string; dueOn: string; feedbackUntil: string; minutes: number | null; leads: Named[]; assignmentId?: string | null;
};
export type CopyItem = {
  id: string; section: Section; kind: string | null; title: string; body: string; startsOn: string | null; endsOn: string | null; observedOn: string | null; prep: string | null; lead: string | null; deadline: string | null;
  rooms?: string[]; roles?: string[]; sourceType: string; sourceId: string | null;
};
export type Person = { staffId: string; name: string; email: string | null; hasLogin: boolean; issue: string | null; rooms: string[]; roles: string[]; assigned: Record<string, string> };
export type Snapshot = { edition: UpdateEdition; rounds: CopyRound[]; items: CopyItem[]; people: Person[] };
/** What one person receives. */
export type StaffCopy = { edition: UpdateEdition; person: { name: string; hasLogin: boolean }; rounds: CopyRound[]; items: CopyItem[] };

export type Counts = { assigned: number; people: number; signed: number; due: number; overdue: number; upcoming: number; away: number; ended: number; questions: number; suggestions: number };
export type DeliveryCounts = { total: number; sent: number; waiting: number; trouble: number; notEmailed: number };
export type EditionRow = {
  id: string; month: string; kind: "monthly" | "correction"; status: "draft" | "scheduled" | "published"; title: string; subject: string; sendDate: string | null; sendTime: string; sendAt: string | null; publishedAt: string | null; updatedAt: string;
  holdReason: string | null; version: number; approvedBy: string | null; preparedBy: string; counts: Counts; delivery: DeliveryCounts;
};
export type Manager = { id: string; name: string; role: string; canApprove: boolean };
export type HomeData = {
  today: string; now: string; canApprove: boolean; isAdmin: boolean; me: string; noLogin: number; openReplies: number; managers: Manager[]; editions: EditionRow[];
  settings: { autoPrepare: boolean; prepareDay: number; sendTime: string; signoff: string; signoffNames: string; replyLead: string | null; lastError: string | null };
};
export type Audience = { mode: "all" | "selected"; relievers: string[]; rooms: string[]; roles: string[]; include: string[]; exclude: string[] };
export type EditItem = {
  id: string; section: Section; kind: string | null; title: string; body: string; startsOn: string | null; endsOn: string | null; observedOn: string | null; prep: string | null; lead: string | null; deadline: string | null; rooms: string[]; roles: string[];
  sourceType: string; sourceId: string | null; sourceLabel: string | null; sourceHref: string | null; why: string | null; state: "suggested" | "included" | "dismissed"; needsOk: boolean; ok: boolean; sourceNew: Record<string, any> | null; sourceOld: Record<string, any> | null; gone: boolean;
  /** Accept the calendar's new details (sent once with a save). */
  accept?: boolean;
};
export type RoundRow = {
  id: string; policyId: string; versionId: string; version: number; policyTitle: string; purpose: "draft_review" | "approved_read"; roundNo: number; heading: string; scenario: string; question: string; about: string; changeSummary: string; compareVersionId: string | null;
  opensOn: string; dueOn: string; feedbackUntil: string; decisionOn: string | null; practiceCheckOn: string | null; minutes: number | null; assignMode: "recipients" | "chosen"; status: "planned" | "open" | "replaced" | "withdrawn" | "closed" | "decided"; statusNote: string | null; stale: string | null; rev: number; replaces: string | null; createdAt: string;
  leads: Named[]; counts: Counts; assignees: string[];
};
export type EditionData = {
  row: EditionRow; preheader: string; greeting: string; intro: string; signoff: string; signoffNames: string; replyLead: string | null; sendIssue: string | null; audience: Audience; remindDays: number | null;
  items: EditItem[]; rounds: RoundRow[]; openRounds: RoundRow[]; snapshot: Snapshot; fingerprint: string | null; problems: Array<{ key: string; text: string }>;
  staff: Array<{ id: string; name: string; relief: boolean; roomId: string | null; hasLogin: boolean }>; rooms: Named[]; corrections: EditionRow[];
};

export type PersonState = "signed" | "removed" | "withdrawn" | "superseded" | "deferred" | "closed" | "upcoming" | "away" | "overdue" | "awaiting";
export type Message = { id: string; fromLead: boolean; name: string; body: string; at: string };
export type FeedbackKind = "suggestion" | "question" | "korero" | "say";
export type Feedback = { id: string; roundId: string | null; staffId: string | null; name: string; kind: FeedbackKind; body: string; status: "open" | "answered" | "resolved" | "deferred"; at: string; ownerId: string | null; owner: string | null; followUpOn: string | null; seenBy: Named[]; signed: boolean; messages: Message[] };
export type Decision = {
  id: string; decision: "change" | "no_change" | "deferred"; noFeedback: boolean; themes: string; reason: string; effectiveOn: string | null; actionText: string | null; actionOwner: string | null; practiceCheckOn: string | null; practiceCheckedOn: string | null; practiceResult: string | null;
  by: string; at: string; reviewRecorded: boolean; summary: string | null; includeNext: boolean;
};
export type RoundPerson = { assignmentId: string; staffId: string | null; name: string; state: PersonState; dueOn: string; note: string | null; awayUntil: string | null; hasLogin: boolean; current: boolean; signedAt: string | null; receipt: number | null; openItems: number; offline: boolean; remindedAt: string | null };
export type Offline = { id: string; who: "staff" | "whanau"; name: string | null; what: "invited" | "contributed" | "read"; channel: string; on: string; summary: string; by: string };
export type RoundView = {
  today: string; me: string; isLead: boolean; canApprove: boolean; isAdmin: boolean; round: RoundRow; replacedBy: string | null; people: RoundPerson[]; feedback: Feedback[]; hidden: number; feedbackCount: number; offline: Offline[]; decisions: Decision[];
  policy: { currentVersionId: string | null; nextReviewDate: string | null; reviewCycle: string | null; newest: { id: string; number: number; status: string; changeSummary: string | null } | null };
  editions: Array<{ id: string; title: string; at: string }>; history: Array<{ at: string; who: string; what: string }>;
};
export type Delivery = { id: string; kind: "update" | "reminder" | "review" | "reply"; linkEnded: boolean; name: string; staffId: string | null; email: string | null; nowEmail: string | null; status: "queued" | "sending" | "sent" | "failed" | "held" | "unsure" | "not_emailed" | "skipped"; reason: string | null; at: string; hasLogin: boolean };
export type ReportData = { today: string; canApprove: boolean; me: string; row: EditionRow; remindDays: number | null; rounds: RoundRow[]; deliveries: Delivery[]; says: Feedback[]; saysHidden: number; managers: Named[] };
export type PolicyTeamReview = { round: RoundRow; decisions: Decision[]; whanau: number; feedbackCount: number };
export type Occasion = { id: string; title: string; startsOn: string; endsOn: string | null; observedOn: string | null; sourceName: string; sourceUrl: string | null; confirmed: boolean; whyHere: string | null; guidance: string | null; resourceUrl: string | null; invitation: string | null; roomLead: string | null; prepareBy: string | null; relevant: boolean };

export type MyReview = {
  id: string; policyTitle: string; heading: string; scenario: string; question: string; about: string; changeSummary: string; purpose: "draft_review" | "approved_read"; version: number; versionId: string; opensOn: string; dueOn: string; feedbackUntil: string; minutes: number | null;
  state: PersonState; note: string | null; leads: Named[]; compareVersion: number | null; file: { name: string; mime: string | null } | null; compareFile: { name: string; mime: string | null } | null; canFeedback: boolean; receipt: { no: number; at: string; wording: string; name: string; mark: Mark; link: boolean } | null; decision: { decision: string; summary: string; on: string } | null;
};
export type MyThread = { id: string; assignmentId: string | null; about: string; kind: FeedbackKind; body: string; at: string; status: string; seenBy: string[]; unread: number; messages: Message[] };
export type MyData = { linked: boolean; today: string; name: string; reviews: MyReview[]; editions: Array<{ id: string; title: string; month: string; kind: string; at: string }>; threads: MyThread[] };
export type MyReviewPage = { found: boolean; linked: boolean; name?: string; today?: string; review?: MyReview; next?: string | null; threads?: MyThread[] };
export type MyEdition = StaffCopy & { today: string; replyTo: string | null; current: Record<string, { gone?: boolean; title?: string; note?: string; start?: string; end?: string; from?: string | null; to?: string | null }> };

/** A signature: lines drawn on a 600 x 200 box (x, y, x, y …), or a typed name. */
export type Mark = { kind: "drawn"; lines: number[][] } | { kind: "typed"; name: string };
/** What someone has sent, without the words: a link can be forwarded. */
export type SentItem = Omit<MyThread, "body" | "messages" | "unread">;
export type LinkEnd = { state: "unknown" | "ended" | "newer" };
export type LinkHome = { state: "ok"; name: string; today: string; scope: "update" | "reply"; edition?: MyEdition | null; reviews?: MyReview[]; sent?: SentItem[]; threads?: MyThread[] };
export type LinkReview = { state: "ok"; name: string; today: string; scope: "update"; found: boolean; review?: MyReview; next?: string | null; sent: SentItem[] };
export type SignOff = { policyId: string; versionId: string; policyTitle: string; version: number; purpose: "draft_review" | "approved_read"; centre: string; today: string; file: { name: string; mime: string | null } | null; signed: Array<{ name: string; at: string; no: number; mark: Mark; link: boolean }>; waiting: string[] };
