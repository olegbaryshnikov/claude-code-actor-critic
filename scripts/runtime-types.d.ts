export type SessionInput = {
  session_id?: string;
  cwd?: string;
  [key: string]: unknown;
};

export type Clarification = { id: string; text: string; createdAt?: number; receivedAt?: string; images?: unknown[] };

export type PromptKey =
  | "actorInitial" | "criticInitialReview" | "criticReview" | "formulateInitial"
  | "formulateFollowup" | "clarification" | "critique" | "handoffInstruction"
  | "clarityInstruction" | "completionInstruction" | "actorLanguageInstruction"
  | "criticLanguageInstruction" | "criticRespondInLanguage" | "criticActorFacingLanguage"
  | "criticMixedLanguage" | "taskHeader" | "outputHeader" | "clarificationHeader"
  | "criticTask" | "userQueryHeader" | "formulateTask" | "critiqueHeader"
  | "emptyOutputPlaceholder" | "taskFinishedNote" | "reviewCheckpointQuestion";

export type PromptConfig = Omit<Record<PromptKey, string>, "actorLanguageInstruction" | "criticLanguageInstruction"> & {
  actorLanguageInstruction?: string;
  criticLanguageInstruction?: string;
};
export type LocaleMessages = {
  languageLabel: string; handoffInstruction: string; clarityInstruction: string;
  completionInstruction: string; taskHeader: string; outputHeader: string;
  clarificationHeader: string; criticTask: string; userQueryHeader: string;
  formulateTask: string; formulateFollowup: string; critiqueHeader: string;
  emptyOutputPlaceholder: string; taskFinishedNote: string; reviewCheckpointQuestion: string;
  respondInLanguage: string; criticRespondInLanguage: string;
  actorFacingLanguageTemplate: string; mixedLanguageTemplate: string;
};
export type MessageBlock = { type: string; text?: string };
export type TemplateToken = { kind: "literal"; text: string } | { kind: "placeholder"; name: string };
export type TranscriptMessage = {
  role: string;
  content?: MessageBlock[];
  summary?: string;
};
export type ProjectedTranscriptEntry = {
  sourceEntry: { id: string };
  messages: TranscriptMessage[];
};

export type RuntimeState = {
  sessionId: string;
  enabled: boolean;
  generation: number;
  phase: string;
  iteration: number;
  criticSessionId: string | null;
  criticInitialized: boolean;
  actorLanguagePending: boolean;
  taskReviewed: boolean;
  initialTask: string | undefined;
  taskId: string | null;
  clarifications: Clarification[];
  runtimeOverrides?: Record<string, unknown>;
  lastOutcome?: string;
  lastError?: string;
  [key: string]: unknown;
};

export type SupportedLocale =
  | "en"
  | "ru"
  | "zh-CN"
  | "es"
  | "pt"
  | "fr"
  | "de"
  | "ja"
  | "ko"
  | "ar"
  | "hi";

export type ActorCriticConfig = {
  enabled: boolean;
  followupFormat: "user" | "critique";
  midTaskInputRecipient: "critic" | "actor";
  criticFormulatesTask: boolean;
  askBeforeCriticReview: boolean;
  maxCriticRounds: number;
  displayMode: "both" | "actor";
  languageRules: boolean;
  actorLanguage?: SupportedLocale;
  criticLanguage?: SupportedLocale;
  criticModel?: string;
  criticThinkingLevel?: string;
  criticTools: string[];
  prompts: PromptConfig;
  [key: string]: unknown;
};

export type TranscriptEntry = {
  type?: string;
  message?: { role?: string; content?: unknown };
  parentUuid?: string | null;
  uuid?: string;
  [key: string]: unknown;
};
