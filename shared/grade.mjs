// Deterministic grading. No LLM at runtime: the bank JSON carries everything needed.
import { normOptionId } from "./question.mjs";

/** Normalize program output for comparison: CRLF → LF, drop trailing spaces, trim blank edges. */
export function normalizeOutput(text, { ignoreCase = false } = {}) {
  let t = String(text ?? "").replace(/\r\n?/g, "\n");
  if (ignoreCase) t = t.toLowerCase();
  t = t
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/g, ""))
    .join("\n");
  return t.replace(/^\n+/, "").replace(/\n+$/, "");
}

const isNumber = (tok) => tok !== "" && Number.isFinite(Number(tok));

/** Compare expected vs actual program output. Returns true when they match. */
export function compareOutput(expected, actual, compare = {}) {
  let e = normalizeOutput(expected, compare);
  let a = normalizeOutput(actual, compare);
  if (compare.ignoreOrder) {
    const sortLines = (s) => s.split("\n").sort().join("\n");
    e = sortLines(e);
    a = sortLines(a);
  }
  if (e === a) return true;
  if (compare.floatTolerance != null) {
    const te = e.split(/\s+/);
    const ta = a.split(/\s+/);
    if (te.length === ta.length && te.length > 0 && te.every(isNumber) && ta.every(isNumber)) {
      return te.every((tok, i) => Math.abs(Number(tok) - Number(ta[i])) <= compare.floatTolerance);
    }
  }
  return false;
}

/** Normalize a fill-in-the-blank / short-answer text: trim, collapse whitespace, optional case fold. */
export function normalizeText(text, ignoreCase = false) {
  let t = String(text ?? "").replace(/\s+/g, " ").trim();
  if (ignoreCase) t = t.toLowerCase();
  return t;
}

export function blankMatches(spec, input) {
  const raw = String(input ?? "").trim();
  if (spec.regex) {
    return spec.accept.some((pattern) => {
      try {
        return new RegExp(`^(?:${pattern})$`, spec.ignoreCase ? "i" : "").test(raw);
      } catch {
        return false;
      }
    });
  }
  const value = normalizeText(raw, spec.ignoreCase);
  return spec.accept.some((candidate) => normalizeText(candidate, spec.ignoreCase) === value);
}

function make(status, score, detail, correctAnswer) {
  return { status, score, detail, correctAnswer };
}

/**
 * Grade a non-code question.
 * answer shapes: single {choice}, multiple {choices}, boolean {value}, fill {blanks},
 * short {text} | {selfGrade}, predict {output}, match {mapping}.
 */
export function grade(question, answer = {}) {
  switch (question.type) {
    case "single": {
      const chosen = typeof answer.choice === "string" ? normOptionId(answer.choice) : null;
      const options = question.options.map((o) => ({
        id: o.id,
        text: o.text,
        chosen: o.id === chosen,
        correct: o.id === question.answer,
      }));
      const ok = chosen === question.answer;
      return make(ok ? "correct" : "incorrect", ok ? 1 : 0, { options }, question.answer);
    }
    case "multiple": {
      const chosen = new Set((Array.isArray(answer.choices) ? answer.choices : []).map(normOptionId));
      const correctIds = new Set(question.answer);
      const options = question.options.map((o) => ({
        id: o.id,
        text: o.text,
        chosen: chosen.has(o.id),
        correct: correctIds.has(o.id),
      }));
      let hits = 0;
      let wrong = 0;
      for (const o of options) {
        if (o.chosen && o.correct) hits += 1;
        if (o.chosen && !o.correct) wrong += 1;
      }
      const exact = hits === correctIds.size && wrong === 0;
      const score = exact ? 1 : Math.max(0, (hits - wrong) / correctIds.size);
      return make(exact ? "correct" : hits > 0 ? "partial" : "incorrect", score, { options }, question.answer);
    }
    case "boolean": {
      const chosen = answer.value === true;
      const ok = chosen === question.answer;
      return make(ok ? "correct" : "incorrect", ok ? 1 : 0, { chosen, correct: question.answer }, question.answer);
    }
    case "fill": {
      const inputs = Array.isArray(answer.blanks) ? answer.blanks : [];
      const blanks = question.answers.map((spec, i) => {
        const input = String(inputs[i] ?? "");
        return { input, correct: blankMatches(spec, input), accept: spec.accept };
      });
      const hits = blanks.filter((b) => b.correct).length;
      const score = blanks.length ? hits / blanks.length : 0;
      const status = hits === blanks.length ? "correct" : hits > 0 ? "partial" : "incorrect";
      return make(status, score, { blanks }, question.answers.map((spec) => spec.accept[0]));
    }
    case "short": {
      const rubric = question.rubric ?? [];
      if (rubric.length === 0) {
        // No rubric: the learner compares with the sample answer and self-grades.
        return make("pending", 0, { needsSelfGrade: true, items: [] }, {
          sampleAnswer: question.sampleAnswer ?? "",
          rubric: [],
        });
      }
      const text = normalizeText(answer.text, true);
      const items = rubric.map((item) => {
        const matched = item.anyOf.find((kw) => text.includes(normalizeText(kw, true))) ?? null;
        return { label: item.label ?? item.anyOf[0], hit: matched !== null, matched };
      });
      const hits = items.filter((i) => i.hit).length;
      const score = hits / items.length;
      const status = hits === items.length ? "correct" : hits > 0 ? "partial" : "incorrect";
      return make(status, score, { needsSelfGrade: false, items }, {
        sampleAnswer: question.sampleAnswer ?? "",
        rubric: items.map((i) => i.label),
      });
    }
    case "predict": {
      const input = String(answer.output ?? "");
      const accepted = question.answer;
      const pass = accepted.some((expected) => compareOutput(expected, input, question.compare ?? {}));
      return make(pass ? "correct" : "incorrect", pass ? 1 : 0, { input, accepted }, accepted);
    }
    case "match": {
      const mapping = answer.mapping && typeof answer.mapping === "object" ? answer.mapping : {};
      const byId = new Map(question.pairs.map((p) => [p.id, p]));
      const pairs = question.pairs.map((p) => {
        const chosenId = mapping[p.id] ?? null;
        return { id: p.id, left: p.left, right: p.right, chosenId, correct: chosenId === p.id };
      });
      const hits = pairs.filter((p) => p.correct).length;
      const score = hits / pairs.length;
      const status = hits === pairs.length ? "correct" : hits > 0 ? "partial" : "incorrect";
      const correct = {};
      for (const p of pairs) correct[p.id] = p.id;
      void byId;
      return make(status, score, { pairs }, correct);
    }
    default:
      return make("incorrect", 0, { error: `不支持的题型: ${question.type}` }, null);
  }
}
