// Bank validation: structure (JSON Schema) + semantics (per-type rules).
// Error messages are written for code agents: exact path, what is wrong, and how to fix it.
import { readFileSync } from "node:fs";
import Ajv2020 from "ajv/dist/2020.js";
import {
  SCHEMA_VERSION,
  QUESTION_TYPES,
  TYPE_FIELDS,
  COMMON_FIELDS,
  optionId,
  normOptionId,
  findFillPlaceholders,
} from "./question.mjs";

const schema = JSON.parse(readFileSync(new URL("../schema/bank.schema.json", import.meta.url), "utf8"));
const Ajv = Ajv2020.default ?? Ajv2020;
const ajv = new Ajv({ allErrors: true, strict: false });
const validateStructure = ajv.compile(schema);

const TYPE_NAMES = {
  object: "对象",
  array: "数组",
  string: "字符串",
  boolean: "布尔值",
  number: "数字",
  integer: "整数",
  null: "null",
};

function formatPath(instancePath, extra) {
  let out = "";
  for (const part of String(instancePath ?? "").split("/").filter(Boolean)) {
    out += /^\d+$/.test(part) ? `[${part}]` : out ? `.${part}` : part;
  }
  if (extra) out += out ? `.${extra}` : extra;
  return out || "(根对象)";
}

function getAt(root, instancePath) {
  let cur = root;
  for (const part of String(instancePath ?? "").split("/").filter(Boolean)) {
    if (cur == null) return undefined;
    cur = cur[part];
  }
  return cur;
}

function describeAjvError(e, raw) {
  const p = e.params ?? {};
  const path = formatPath(e.instancePath);
  switch (e.keyword) {
    case "required":
      return { path: formatPath(e.instancePath, p.missingProperty), message: `缺少必填字段 ${p.missingProperty}` };
    case "additionalProperties":
      return { path: formatPath(e.instancePath, p.additionalProperty), message: `不允许的字段 ${p.additionalProperty}` };
    case "type": {
      const value = getAt(raw, e.instancePath);
      const actual = Array.isArray(value) ? "数组" : value === null ? "null" : TYPE_NAMES[typeof value] ?? typeof value;
      return { path, message: `类型应为${TYPE_NAMES[p.type] ?? p.type}，实际是${actual}` };
    }
    case "enum":
      return { path, message: `取值必须是以下之一：${p.allowedValues.join(" | ")}` };
    case "const":
      return { path, message: `取值必须是 ${JSON.stringify(p.allowedValue)}` };
    case "minItems":
      return { path, message: `至少需要 ${p.limit} 项` };
    case "minLength":
      return { path, message: "不能为空" };
    case "minimum":
      return { path, message: `不能小于 ${p.limit}` };
    case "maximum":
      return { path, message: `不能大于 ${p.limit}` };
    case "exclusiveMinimum":
      return { path, message: `必须大于 ${p.limit}` };
    case "pattern":
      return { path, message: `格式不合法（应匹配正则 ${p.pattern}）` };
    case "oneOf":
      return { path, message: "类型不合法：应为字符串，或带 id 和 text 的对象" };
    default:
      return { path, message: e.message ?? "不合法" };
  }
}

const FIELD_HINTS = {
  options: "options 只用于 single / multiple",
  answer: "answer 只用于 single / multiple / boolean / predict",
  answers: "answers 只用于 fill",
  rubric: "rubric 只用于 short",
  sampleAnswer: "sampleAnswer 只用于 short",
  pairs: "pairs 只用于 match",
  code: "code 只用于 predict（读代码题）；编程题请用 starter",
  starter: "starter 只用于 code",
  harness: "harness 只用于 code",
  solution: "solution 只用于 code",
  tests: "tests 只用于 code",
  mode: "mode 只用于 code",
  bugHint: "bugHint 只用于 code",
};

/**
 * Validate a raw bank object.
 * @param {object} raw parsed JSON
 * @param {{bankId?: string, languages?: string[]}} opts languages = ids configured in config/runtimes.json
 * @returns {{errors: {path: string, message: string, hint?: string}[], warnings: {path: string, message: string, hint?: string}[]}}
 */
export function validateBank(raw, { bankId, languages = [] } = {}) {
  const errors = [];
  const warnings = [];
  const err = (path, message, hint) => errors.push({ path, message, hint });
  const warn = (path, message, hint) => warnings.push({ path, message, hint });

  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    err("(根对象)", "题库必须是一个 JSON 对象");
    return { errors, warnings };
  }

  if (!validateStructure(raw)) {
    const ajvErrors = validateStructure.errors ?? [];
    const oneOfPaths = ajvErrors.filter((e) => e.keyword === "oneOf").map((e) => e.instancePath);
    const seen = new Set();
    for (const e of ajvErrors) {
      if (e.keyword !== "oneOf" && oneOfPaths.some((p) => e.instancePath.startsWith(p + "/"))) continue;
      const described = describeAjvError(e, raw);
      const key = described.path + "|" + described.message;
      if (seen.has(key)) continue;
      seen.add(key);
      errors.push(described);
    }
    return { errors, warnings };
  }

  if (bankId && !/^[A-Za-z0-9][A-Za-z0-9._\-\/]*$/.test(bankId)) {
    warn("(文件路径)", `题库 id "${bankId}" 含有特殊字符，建议只用字母、数字、-、_ 和 /`);
  }
  if (!raw.description) warn("description", "建议填写 description，说明这份题库覆盖哪些内容");
  if (raw.language && languages.length && !languages.includes(raw.language)) {
    err("language", `未知语言 "${raw.language}"，已配置：${languages.join(", ")}`, "在 config/runtimes.json 中添加该语言，或改用已配置的语言");
  }

  const seenIds = new Map();
  raw.questions.forEach((q, i) => {
    const ctx = `questions[${i}]`;
    const tag = `${ctx} (id=${q.id}, type=${q.type})`;
    if (seenIds.has(q.id)) {
      err(`${ctx}.id`, `题目 id "${q.id}" 重复（与 questions[${seenIds.get(q.id)}] 相同）`, "每道题的 id 在题库内必须唯一");
    }
    seenIds.set(q.id, i);

    const spec = TYPE_FIELDS[q.type];
    if (!spec) {
      err(`${ctx}.type`, `未知题型 "${q.type}"，可选：${QUESTION_TYPES.join(", ")}`);
      return;
    }
    for (const field of spec.required) {
      if (q[field] === undefined) err(`${ctx}.${field}`, `type=${q.type} 的题目必须包含 ${field}`);
    }
    const allowed = new Set([...COMMON_FIELDS, ...spec.required, ...spec.optional]);
    for (const field of Object.keys(q)) {
      if (!allowed.has(field)) {
        err(`${ctx}.${field}`, `type=${q.type} 的题目不应包含字段 ${field}`, FIELD_HINTS[field] ?? "删除该字段，或修改 type");
      }
    }
    if (!q.explanation) warn(`${ctx}.explanation`, `${tag} 缺少 explanation：解析是学习的关键，建议补上`);

    switch (q.type) {
      case "single":
      case "multiple": {
        const norm = q.options.map((o, k) =>
          typeof o === "string" ? { id: optionId(k), text: o } : { id: normOptionId(o.id), text: o.text },
        );
        const ids = norm.map((o) => o.id);
        const dupId = ids.find((id, k) => ids.indexOf(id) !== k);
        if (dupId) err(`${ctx}.options`, `选项 id "${dupId}" 重复`);
        const texts = norm.map((o) => o.text.trim());
        const dupText = texts.find((t, k) => texts.indexOf(t) !== k);
        if (dupText) warn(`${ctx}.options`, `选项文本重复："${dupText}"`);
        if (q.type === "single") {
          if (typeof q.answer !== "string") {
            err(`${ctx}.answer`, '单选题的 answer 应为选项 id（字符串），例如 "b"');
          } else if (!ids.includes(normOptionId(q.answer))) {
            err(`${ctx}.answer`, `answer "${q.answer}" 不在选项 id 中（可选：${ids.join(", ")}）`);
          }
        } else if (!Array.isArray(q.answer)) {
          err(`${ctx}.answer`, '多选题的 answer 应为选项 id 数组，例如 ["a", "c"]');
        } else {
          const ans = q.answer.map(normOptionId);
          if (ans.length < 2) err(`${ctx}.answer`, "多选题至少应有 2 个正确选项；只有 1 个时请改用 single");
          if (new Set(ans).size !== ans.length) err(`${ctx}.answer`, "answer 中有重复的选项 id");
          const bad = ans.filter((a) => !ids.includes(a));
          if (bad.length) err(`${ctx}.answer`, `answer 中的 ${bad.join(", ")} 不在选项 id 中（可选：${ids.join(", ")}）`);
        }
        break;
      }
      case "boolean":
        if (typeof q.answer !== "boolean") err(`${ctx}.answer`, "判断题的 answer 应为 true 或 false");
        break;
      case "fill": {
        const found = findFillPlaceholders(q.prompt);
        const expected = q.answers.map((_, k) => k + 1);
        if (JSON.stringify(found) !== JSON.stringify(expected)) {
          const want = expected.map((k) => `{{${k}}}`).join(" ");
          const got = found.map((k) => `{{${k}}}`).join(" ") || "无";
          err(
            `${ctx}.prompt`,
            `填空题 prompt 中的占位符应依次为 ${want}（共 ${q.answers.length} 个，对应 answers 的 ${q.answers.length} 项），实际是 ${got}`,
            "在 prompt 里用 {{1}}、{{2}}… 标记空格",
          );
        }
        q.answers.forEach((spec, k) => {
          if (!spec.regex) return;
          for (const pattern of spec.accept) {
            try {
              new RegExp(pattern);
            } catch (e) {
              err(`${ctx}.answers[${k}].accept`, `正则表达式无效：${pattern}（${e.message}）`);
            }
          }
        });
        break;
      }
      case "short":
        if (!q.rubric && !q.sampleAnswer) {
          err(ctx, "简答题需要 rubric（关键词评分点）或 sampleAnswer（参考答案）中的至少一项");
        } else if (q.rubric && !q.sampleAnswer) {
          warn(`${ctx}.sampleAnswer`, "有 rubric 但没有 sampleAnswer：建议补上参考答案，判分后展示");
        }
        break;
      case "predict": {
        const lang = q.language ?? raw.language;
        if (!lang) err(`${ctx}.language`, "predict 题需要 language（题目上或题库上）");
        else if (languages.length && !languages.includes(lang)) {
          err(`${ctx}.language`, `未知语言 "${lang}"，已配置：${languages.join(", ")}`);
        }
        if (typeof q.answer !== "string" && !Array.isArray(q.answer)) {
          err(`${ctx}.answer`, "predict 的 answer 应为期望输出（字符串或字符串数组）");
        }
        break;
      }
      case "match": {
        const lefts = q.pairs.map((p) => p.left.trim());
        const rights = q.pairs.map((p) => p.right.trim());
        const dupLeft = lefts.find((t, k) => lefts.indexOf(t) !== k);
        const dupRight = rights.find((t, k) => rights.indexOf(t) !== k);
        if (dupLeft) err(`${ctx}.pairs`, `左侧内容重复："${dupLeft}"`, "配对题的每一项都应唯一，否则无法判分");
        if (dupRight) err(`${ctx}.pairs`, `右侧内容重复："${dupRight}"`, "配对题的每一项都应唯一，否则无法判分");
        break;
      }
      case "code": {
        const lang = q.language ?? raw.language;
        if (!lang) {
          err(`${ctx}.language`, "编程题需要 language（题目上或题库上）");
        } else if (languages.length && !languages.includes(lang)) {
          err(`${ctx}.language`, `未知语言 "${lang}"，已配置：${languages.join(", ")}`, "在 config/runtimes.json 中添加该语言");
        }
        if (q.mode === "fix" && !q.bugHint) {
          warn(`${ctx}.bugHint`, "mode=fix 的题建议提供 bugHint，指出 bug 在哪里");
        }
        if (!q.solution) {
          warn(`${ctx}.solution`, "建议提供 solution：校验器会用它验证测试用例是否正确，学习者通过后也会看到它");
        }
        if (q.tests.every((t) => t.hidden)) {
          warn(`${ctx}.tests`, "所有用例都是 hidden：至少保留一个 hidden=false 的示例用例，方便学习者本地运行调试");
        }
        if (q.tests.some((t) => t.expected.trim() === "")) {
          warn(`${ctx}.tests`, "有 expected 为空的用例：请确认程序确实不输出任何内容");
        }
        break;
      }
      default:
        break;
    }
  });

  void SCHEMA_VERSION;
  return { errors, warnings };
}
