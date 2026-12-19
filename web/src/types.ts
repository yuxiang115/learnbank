export type QuestionType = "single" | "multiple" | "boolean" | "fill" | "short" | "predict" | "match" | "code";
export type AnswerStatus = "unanswered" | "correct" | "partial" | "incorrect";
export type GradeStatus = "correct" | "partial" | "incorrect" | "pending";
export type EngineKind = "browser" | "local" | "none";
export type EnginePref = "auto" | "browser" | "local";

export interface Progress {
  status: AnswerStatus;
  attempts: number;
  correctStreak: number;
  lastAt: string | null;
  revealed: boolean;
}

export interface Draft {
  code?: string;
  answer?: Record<string, unknown>;
  updatedAt?: string;
}

export interface Option {
  id: string;
  text: string;
}

export interface BaseQuestion {
  id: string;
  type: QuestionType;
  prompt: string;
  hint: string | null;
  difficulty: number | null;
  tags: string[];
  points: number | null;
  progress: Progress;
  draft: Draft | null;
}

export interface ChoiceQuestion extends BaseQuestion {
  type: "single" | "multiple";
  options: Option[];
}

export interface BooleanQuestion extends BaseQuestion {
  type: "boolean";
}

export interface FillQuestion extends BaseQuestion {
  type: "fill";
  blanks: number;
}

export interface ShortQuestion extends BaseQuestion {
  type: "short";
}

export interface PredictQuestion extends BaseQuestion {
  type: "predict";
  language: string;
  code: string;
}

export interface MatchQuestion extends BaseQuestion {
  type: "match";
  lefts: Option[];
  rights: Option[];
}

export interface VisibleTest {
  name: string;
  stdin: string;
  expected: string;
}

export interface CompareOptions {
  ignoreCase?: boolean;
  ignoreOrder?: boolean;
  floatTolerance?: number;
}

export interface CodeQuestion extends BaseQuestion {
  type: "code";
  language: string;
  mode: "write" | "fix";
  bugHint: string | null;
  starter: string;
  harness: string | null;
  timeLimitMs: number;
  compare: CompareOptions;
  engine: "auto" | "browser" | "local";
  usesHarness: boolean;
  tests: VisibleTest[];
  hiddenCount: number;
}

export type Question =
  | ChoiceQuestion
  | BooleanQuestion
  | FillQuestion
  | ShortQuestion
  | PredictQuestion
  | MatchQuestion
  | CodeQuestion;

export interface GradeResult {
  status: GradeStatus;
  score: number;
  detail: Record<string, any>;
  correctAnswer: any;
  explanation: string;
  progress: Progress;
}

export interface RevealResult {
  correctAnswer: any;
  explanation: string;
  solution: string | null;
  progress: Progress;
}

export interface TestResult {
  index: number;
  name: string;
  hidden: boolean;
  pass: boolean | null;
  stdin: string;
  expected: string | null;
  actual: string;
  stderr: string;
  exitCode: number | null;
  timedOut: boolean;
  outputLimit?: boolean;
  durationMs: number | null;
}

export interface RunOutput {
  ok: boolean;
  error?: string;
  language: string;
  build?: { ok: boolean; stderr: string; durationMs: number } | null;
  results: TestResult[];
  passed: number;
  total: number;
  graded?: { status: GradeStatus; score: number };
  progress?: Progress;
  explanation?: string;
  solution?: string | null;
  engine: "browser" | "local";
  engineLabel: string;
}

export interface BankCounts {
  total: number;
  correct: number;
  partial: number;
  incorrect: number;
  unanswered: number;
  answered: number;
  accuracy: number | null;
  lastStudiedAt?: string | null;
}

export interface BankSummary {
  id: string;
  title: string;
  description: string;
  source: { book?: string; author?: string; chapter?: string | number; section?: string; pages?: string; url?: string; note?: string };
  tags: string[];
  language: string | null;
  estimatedMinutes: number | null;
  counts: BankCounts;
  types: Partial<Record<QuestionType, number>>;
  warnings: number;
}

export interface BookGroup {
  title: string;
  author: string | null;
  banks: BankSummary[];
}

export interface BankIssue {
  path: string;
  message: string;
  hint?: string;
}

export interface BankError {
  id: string;
  file: string;
  errors: BankIssue[];
  warnings: BankIssue[];
}

export interface LocalRuntime {
  id: string;
  label: string;
  available: boolean;
  version: string | null;
}

export interface HomeData {
  revision: string;
  stats: BankCounts & { review: number };
  books: BookGroup[];
  ungrouped: BankSummary[];
  errors: BankError[];
  runtimes: LocalRuntime[];
}

export interface BankInfo {
  id: string;
  title: string;
  description: string;
  source: BankSummary["source"];
  tags: string[];
  language: string | null;
  estimatedMinutes: number | null;
  warnings: BankIssue[];
}

export interface BankData {
  bank: BankInfo;
  questions: Question[];
}

export interface ReviewItem {
  bankId: string;
  bankTitle: string;
  question: Question;
  progress: Progress;
  lastAt: string | null;
}

export interface CodeTests {
  language: string;
  harness: string | null;
  timeLimitMs: number;
  compare: CompareOptions;
  tests: { index: number; name: string; stdin: string; expected: string; hidden: boolean }[];
}
