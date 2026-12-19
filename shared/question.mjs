// Question model shared by the server, the CLI and the validator.
// The raw bank JSON (schema/bank.schema.json) is normalized here into one canonical shape.

export const SCHEMA_VERSION = "learnbank/v1";

export const QUESTION_TYPES = ["single", "multiple", "boolean", "fill", "short", "predict", "match", "code"];

export const TYPE_LABELS = {
  single: "单选",
  multiple: "多选",
  boolean: "判断",
  fill: "填空",
  short: "简答",
  predict: "读代码",
  match: "配对",
  code: "编程",
};

// Fields each type requires / may use (beyond COMMON_FIELDS).
export const TYPE_FIELDS = {
  single: { required: ["options", "answer"], optional: [] },
  multiple: { required: ["options", "answer"], optional: [] },
  boolean: { required: ["answer"], optional: [] },
  fill: { required: ["answers"], optional: [] },
  short: { required: [], optional: ["rubric", "sampleAnswer"] },
  predict: { required: ["code", "answer"], optional: ["language", "compare", "skipVerify"] },
  match: { required: ["pairs"], optional: [] },
  code: {
    required: ["starter", "tests"],
    optional: ["language", "harness", "solution", "mode", "bugHint", "timeLimitMs", "compare", "skipVerify", "engine"],
  },
};

export const COMMON_FIELDS = ["id", "type", "prompt", "explanation", "hint", "difficulty", "tags", "points"];

export const DEFAULT_TIME_LIMIT_MS = 3000;

export function optionId(index) {
  return index < 26 ? String.fromCharCode(97 + index) : "o" + (index + 1);
}

/** Single-letter ids are case-insensitive ("B" === "b"). */
export function normOptionId(id) {
  return typeof id === "string" && /^[A-Za-z]$/.test(id) ? id.toLowerCase() : id;
}

/** Sorted list of {{n}} placeholder numbers found in a fill prompt. */
export function findFillPlaceholders(prompt) {
  const found = [];
  const re = /\{\{(\d+)\}\}/g;
  let m;
  while ((m = re.exec(String(prompt ?? ""))) !== null) found.push(Number(m[1]));
  return found.sort((a, b) => a - b);
}

/** Raw question → canonical question. Assumes the bank already passed validation. */
export function normalizeQuestion(q, bank = {}) {
  const out = { ...q };
  if (q.type === "predict" || q.type === "code") {
    out.language = q.language ?? bank.language ?? null;
  }
  if (q.type === "single" || q.type === "multiple") {
    out.options = q.options.map((o, i) =>
      typeof o === "string" ? { id: optionId(i), text: o } : { id: normOptionId(o.id), text: o.text },
    );
    out.answer = q.type === "single" ? normOptionId(q.answer) : q.answer.map(normOptionId);
  } else if (q.type === "predict") {
    out.answer = Array.isArray(q.answer) ? q.answer : [q.answer];
  } else if (q.type === "match") {
    out.pairs = q.pairs.map((p, i) => ({ id: p.id ?? "p" + (i + 1), left: p.left, right: p.right }));
  } else if (q.type === "code") {
    out.mode = q.mode ?? "write";
    out.timeLimitMs = q.timeLimitMs ?? DEFAULT_TIME_LIMIT_MS;
    out.tests = q.tests.map((t, i) => ({
      name: t.name ?? `用例 ${i + 1}`,
      stdin: t.stdin,
      expected: t.expected,
      hidden: Boolean(t.hidden),
    }));
  }
  return out;
}

/** The part of a question the learner is allowed to see before answering. */
export function sanitizeQuestion(q) {
  const base = {
    id: q.id,
    type: q.type,
    prompt: q.prompt,
    hint: q.hint ?? null,
    difficulty: q.difficulty ?? null,
    tags: q.tags ?? [],
    points: q.points ?? null,
  };
  switch (q.type) {
    case "single":
    case "multiple":
      return { ...base, options: q.options.map((o) => ({ id: o.id, text: o.text })) };
    case "boolean":
      return base;
    case "fill":
      return { ...base, blanks: q.answers.length };
    case "short":
      return base;
    case "predict":
      return { ...base, language: q.language, code: q.code };
    case "match":
      return {
        ...base,
        lefts: q.pairs.map((p) => ({ id: p.id, text: p.left })),
        rights: q.pairs.map((p) => ({ id: p.id, text: p.right })),
      };
    case "code":
      return {
        ...base,
        language: q.language,
        mode: q.mode,
        bugHint: q.bugHint ?? null,
        starter: q.starter,
        harness: q.harness ?? null,
        timeLimitMs: q.timeLimitMs,
        compare: q.compare ?? {},
        engine: q.engine ?? "auto",
        usesHarness: Boolean(q.harness),
        tests: q.tests.filter((t) => !t.hidden).map((t) => ({ name: t.name, stdin: t.stdin, expected: t.expected })),
        hiddenCount: q.tests.filter((t) => t.hidden).length,
      };
    default:
      return base;
  }
}
