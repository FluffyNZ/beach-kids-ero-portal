// Shapes returned by ie_state (0157). Everything here was already filtered by
// the database for the person asking: a field that's missing or null is one
// they may not see.

export type IeRoom = { id: string; name: string };
export type IePerson = { profileId: string; name: string; role?: string };

export type IeEvaluation = {
  id: string;
  parent_id: string | null;
  theme_title: string;
  short_question: string;
  full_question: string | null;
  why_matters: string | null;
  already_working: string | null;
  progress_signs: string | null;
  shaped_by: string | null;
  check_back: string | null;
  whariki: string | null;
  plan_year: number | null;
  start_date: string | null;
  schedule: Record<string, string>;
  invite_input: boolean;
  stage: string;
  status: string;
  starter: string | null;
  version: number;
  created_at: string;
  updated_at: string;
  opened_at: string | null;
};

export type IeMine = {
  id: string;
  kind: string;
  phase: string;
  follow_up_of: string | null;
  event_date: string;
  room_id: string | null;
  source: string;
  noticed: string;
  next_text: string | null;
  reference_label: string | null;
  reference_url: string | null;
  whanau: Record<string, any> | null;
  status: "draft" | "shared" | "withdrawn";
  version: number;
  submitted_at: string | null;
  updated_at: string;
  credited_staff_id: string | null;
  credit_confirmed: boolean;
  creditedName: string | null;
  sharedWith: string[];
  versions: Array<{ version: number; savedAt: string; correctionNote: string | null }>;
};

export type IeContribution = {
  id: string;
  kind: string;
  phase: string;
  eventDate: string;
  roomId: string | null;
  source: string;
  status: string;
  submittedAt: string | null;
  version: number;
  followUpOf: string | null;
  noticed: string | null;
  nextText: string | null;
  referenceLabel: string | null;
  whanau: Record<string, any> | null;
  authorName: string | null;
  creditedName: string | null;
  corrected: boolean;
};

export type IeExcerpt = { id: string; contributionId: string | null; roomId: string | null; source: string; phase: string; excerpt: string; status: string; reviewedAt: string };
export type IeKorero = { id: string; meetDate: string | null; meetTime: string | null; durationMin: number; question: string | null; excerptIds: string[]; status: string; guidePublished: boolean; version: number; notes: Record<string, string> | null };
export type IeResponse = { id: string; about: string; aboutId: string | null; body: string; createdAt: string; mine: boolean; authorName: string | null };
export type IeFinding = {
  id: string;
  status: string;
  team_summary: string | null;
  published_at: string | null;
  draft_text?: string;
  disagreements?: string | null;
  voice_impact?: string | null;
  korero_id?: string | null;
  confirmed_at?: string | null;
  version?: number;
  created_at?: string;
};
export type IeActionNote = { id: string; kind: string; body: string; noteDate: string; authorName: string | null; createdAt: string };
export type IeAction = {
  id: string;
  kind: string;
  decision: string;
  reason: string | null;
  baseline: string | null;
  progressSign: string | null;
  instructions: string | null;
  ownerProfileId: string | null;
  ownerName: string | null;
  roomIds: string[];
  trialFrom: string | null;
  trialTo: string | null;
  revisitDate: string | null;
  status: string;
  parentActionId: string | null;
  findingId: string | null;
  taskState: string | null;
  taskId: string | null;
  version: number;
  mine: boolean;
  notes: IeActionNote[] | null;
};
export type IeImpact = {
  id: string;
  result: string | null;
  decision: string | null;
  decision_reason: string | null;
  confirmed_at: string | null;
  next_review_date: string | null;
  action_id?: string | null;
  implemented?: string | null;
  difference?: string | null;
  detail?: Record<string, string>;
  status?: string;
  version?: number;
  next_owner_profile_id?: string | null;
  created_at?: string;
};
export type IeInvite = { id: string; prompt: string; invited_on: string; channel: string; audience: string | null; maori_invite: boolean; created_at: string };
export type IeOutput = { id: string; kind: "whanau_update" | "ero_summary"; content: Record<string, any>; interim: boolean; version: number; status: "draft" | "approved"; approvedVersion: number | null; approvedAt: string | null; approvedBy: string | null };
export type IeRelease = { id: string; outputId: string; outputVersion: number; destination: string; audience: string; releasedAt: string; releasedBy: string | null; withdrawnAt: string | null; evidenceId: string | null };
export type IeHistory = { action: string; objectType: string; from: string | null; to: string | null; reason: string | null; at: string; actorName: string | null };
export type IeGaps = { rooms: Array<{ roomId: string; name: string; count: number }>; whanau: number; childVoice: number; followUps: number; shared: number };

export type IeViewer = { profileId: string; name: string; mgmt: boolean; admin: boolean; lead: boolean; staffId: string | null; roomId: string | null };
export type IeListItem = { id: string; themeTitle: string; shortQuestion: string; stage: string; status: string; planYear: number | null; startDate: string | null; parentId: string | null; updatedAt: string; openedAt: string | null };

export type IeState =
  | { kind: "setup" }
  | { kind: "failed" }
  | { kind: "denied"; reason?: string }
  | {
      kind: "ok";
      today: string;
      viewer: IeViewer;
      rooms: IeRoom[];
      evaluations: IeListItem[];
      evaluation: IeEvaluation | null;
      leads: Array<IePerson & { active: boolean; grantedAt: string; endedAt: string | null }>;
      audience: IePerson[];
      mine: IeMine[];
      contributions: IeContribution[];
      gaps: IeGaps | null;
      excerpts: IeExcerpt[];
      korero: IeKorero[];
      responses: IeResponse[];
      findings: IeFinding[];
      actions: IeAction[];
      impacts: IeImpact[];
      invites: IeInvite[];
      outputs: IeOutput[];
      releases: IeRelease[];
      history: IeHistory[];
      people: IePerson[];
      colleagues: Array<{ staffId: string; name: string }>;
    };
export type IeOk = Extract<IeState, { kind: "ok" }>;
