// Progress summaries and the Markdown learning report that code agents read.
import { TYPE_LABELS } from "./question.mjs";

export const qkey = (bankId, questionId) => `${bankId}::${questionId}`;

export function emptyProgress() {
  return { version: 1, updatedAt: null, questions: {}, drafts: {}, sessions: [] };
}

export function getEntry(progress, bankId, questionId) {
  return progress?.questions?.[qkey(bankId, questionId)] ?? null;
}

export function summarize(bank, progress) {
  const counts = { total: bank.questions.length, correct: 0, partial: 0, incorrect: 0, unanswered: 0, answered: 0 };
  let lastStudiedAt = null;
  for (const q of bank.questions) {
    const entry = getEntry(progress, bank.id, q.id);
    const status = entry?.status;
    if (status === "correct" || status === "partial" || status === "incorrect") {
      counts[status] += 1;
      counts.answered += 1;
      if (entry.lastAt && (!lastStudiedAt || entry.lastAt > lastStudiedAt)) lastStudiedAt = entry.lastAt;
    } else {
      counts.unanswered += 1;
    }
  }
  counts.accuracy = counts.answered ? counts.correct / counts.answered : null;
  return { ...counts, lastStudiedAt };
}

const clip = (text, max) => {
  const s = String(text ?? "");
  return s.length > max ? s.slice(0, max) + "…" : s;
};
const oneLine = (text, max = 160) => clip(String(text ?? "").replace(/\s+/g, " ").trim(), max);
const pct = (value) => (value == null ? "—" : `${Math.round(value * 100)}%`);

function optionText(q, id) {
  return q.options.find((o) => o.id === id)?.text ?? `（选项 ${id}）`;
}

function answerText(q, a) {
  if (!a) return "（未作答）";
  switch (q.type) {
    case "single":
      return a.choice ? optionText(q, a.choice) : "（未选择）";
    case "multiple":
      return (a.choices ?? []).map((id) => optionText(q, id)).join("；") || "（未选择）";
    case "boolean":
      return a.value === true ? "正确" : a.value === false ? "错误" : "（未作答）";
    case "fill":
      return (a.blanks ?? []).map((b, i) => `[${i + 1}] ${b || "（空）"}`).join("  ") || "（未填写）";
    case "short":
      if (a.selfGrade) return `（自评：${a.selfGrade === "correct" ? "已掌握" : "没掌握"}）`;
      return a.text || "（未填写）";
    case "predict":
      return a.output || "（未填写）";
    case "match": {
      const byId = new Map(q.pairs.map((p) => [p.id, p]));
      return q.pairs.map((p) => `${p.left} → ${byId.get(a.mapping?.[p.id])?.right ?? "（未连）"}`).join("；");
    }
    default:
      return "";
  }
}

export function correctText(q) {
  switch (q.type) {
    case "single":
      return optionText(q, q.answer);
    case "multiple":
      return q.answer.map((id) => optionText(q, id)).join("；");
    case "boolean":
      return q.answer ? "正确" : "错误";
    case "fill":
      return q.answers.map((s, i) => `[${i + 1}] ${s.accept[0]}`).join("  ");
    case "short":
      return q.sampleAnswer || (q.rubric ?? []).map((r) => r.label ?? r.anyOf[0]).join("；") || "—";
    case "predict":
      return q.answer.join(" 或 ");
    case "match":
      return q.pairs.map((p) => `${p.left} → ${p.right}`).join("；");
    case "code":
      return "（见参考答案）";
    default:
      return "—";
  }
}

const STATUS_LABELS = { incorrect: "错误", partial: "部分正确", correct: "正确", unanswered: "未作答" };

/**
 * Markdown report for a code agent: where the learner stands, what went wrong, and what to do next.
 * @param {{banks: object[], progress: object, bankId?: string|null, now?: Date}} opts
 */
export function buildReport({ banks, progress, bankId = null, now = new Date() }) {
  const list = bankId ? banks.filter((b) => b.id === bankId) : banks;
  const lines = [];
  lines.push("# LearnBank 学习报告", "", `生成时间：${now.toISOString()}`, "");

  if (list.length === 0) {
    lines.push(bankId ? `没有找到题库 ${bankId}。` : "还没有题库。", "");
    return lines.join("\n");
  }

  const rows = list.map((bank) => ({ bank, counts: summarize(bank, progress) }));
  const total = rows.reduce(
    (acc, r) => {
      for (const k of ["total", "answered", "correct", "partial", "incorrect", "unanswered"]) acc[k] += r.counts[k];
      return acc;
    },
    { total: 0, answered: 0, correct: 0, partial: 0, incorrect: 0, unanswered: 0 },
  );
  const accuracy = total.answered ? total.correct / total.answered : null;

  lines.push("## 总览", "");
  lines.push(
    `- 题库 ${list.length} 个，题目 ${total.total} 道；已作答 ${total.answered}，正确 ${total.correct}（正确率 ${pct(accuracy)}），部分正确 ${total.partial}，错误 ${total.incorrect}，未作答 ${total.unanswered}`,
    "",
  );

  lines.push("## 按题库", "", "| 题库 | 总数 | 已做 | 正确 | 部分 | 错误 | 正确率 |", "|---|---:|---:|---:|---:|---:|---:|");
  for (const { bank, counts } of rows) {
    lines.push(
      `| ${bank.id}（${oneLine(bank.title, 40)}） | ${counts.total} | ${counts.answered} | ${counts.correct} | ${counts.partial} | ${counts.incorrect} | ${pct(counts.accuracy)} |`,
    );
  }
  lines.push("");

  // Tag-level weak points.
  const tags = new Map();
  for (const { bank } of rows) {
    for (const q of bank.questions) {
      const entry = getEntry(progress, bank.id, q.id);
      if (!entry || !["correct", "partial", "incorrect"].includes(entry.status)) continue;
      for (const tag of q.tags ?? []) {
        const t = tags.get(tag) ?? { tag, answered: 0, correct: 0, wrongIds: [] };
        t.answered += 1;
        if (entry.status === "correct") t.correct += 1;
        else t.wrongIds.push(`${bank.id}/${q.id}`);
        tags.set(tag, t);
      }
    }
  }
  const weak = [...tags.values()]
    .map((t) => ({ ...t, accuracy: t.correct / t.answered }))
    .filter((t) => t.accuracy < 0.8)
    .sort((a, b) => a.accuracy - b.accuracy || b.answered - a.answered);
  lines.push("## 薄弱知识点（正确率低于 80%）", "");
  if (weak.length === 0) {
    lines.push("暂无明显薄弱点。", "");
  } else {
    lines.push("| 标签 | 已做 | 正确率 | 出错的题目 |", "|---|---:|---:|---|");
    for (const t of weak.slice(0, 25)) {
      lines.push(`| ${t.tag} | ${t.answered} | ${pct(t.accuracy)} | ${t.wrongIds.slice(0, 8).join(", ")} |`);
    }
    lines.push("");
  }

  // Questions that need attention.
  const attention = [];
  const unanswered = [];
  for (const { bank } of rows) {
    for (const q of bank.questions) {
      const entry = getEntry(progress, bank.id, q.id);
      const status = entry?.status ?? "unanswered";
      if (status === "unanswered") {
        unanswered.push(`${bank.id}/${q.id}`);
        continue;
      }
      if (status === "correct" && !entry.revealed) continue;
      attention.push({ bank, q, entry, status });
    }
  }
  attention.sort((a, b) => String(b.entry.lastAt ?? "").localeCompare(String(a.entry.lastAt ?? "")));

  lines.push("## 需要关注的题目（错误 / 部分正确 / 看过答案）", "");
  if (attention.length === 0) {
    lines.push("没有。", "");
  }
  const MAX_ITEMS = 40;
  for (const { bank, q, entry, status } of attention.slice(0, MAX_ITEMS)) {
    const tagsText = (q.tags ?? []).join(", ");
    const head = `### ${bank.id} · ${q.id}（${TYPE_LABELS[q.type] ?? q.type}${tagsText ? " · " + tagsText : ""}）— ${status === "correct" ? "看过答案" : STATUS_LABELS[status]}`;
    lines.push(head, "");
    lines.push(`- 题目：${oneLine(q.prompt, 220)}`);
    if (q.type === "code") {
      const run = entry.lastRun;
      if (run) {
        lines.push(`- 最近一次提交：通过 ${run.passed}/${run.total} 个用例`);
        if (run.buildError) lines.push(`- 编译错误：\n\n\`\`\`\n${clip(run.buildError, 1500)}\n\`\`\``);
        for (const f of run.failed ?? []) {
          lines.push(
            `- 失败用例「${f.name}」：输入 \`${oneLine(f.stdin, 120)}\`，期望 \`${oneLine(f.expected, 120)}\`，实际 \`${oneLine(f.actual, 120)}\`${f.stderr ? "，stderr: " + oneLine(f.stderr, 200) : ""}`,
          );
        }
      }
      if (entry.lastCode) {
        lines.push(`- 我的代码：`, "", `\`\`\`${q.language ?? ""}\n${clip(entry.lastCode, 2500)}\n\`\`\``, "");
      }
      if (q.solution) lines.push(`- 参考答案：`, "", `\`\`\`${q.language ?? ""}\n${clip(q.solution, 2500)}\n\`\`\``, "");
    } else {
      lines.push(`- 我的作答：${oneLine(answerText(q, entry.lastAnswer), 300)}`);
      lines.push(`- 正确答案：${oneLine(correctText(q), 300)}`);
    }
    if (q.explanation) lines.push(`- 解析：${oneLine(q.explanation, 400)}`);
    lines.push(`- 尝试 ${entry.attempts ?? 1} 次，最近 ${entry.lastAt ?? "—"}`, "");
  }
  if (attention.length > MAX_ITEMS) {
    lines.push(`（其余 ${attention.length - MAX_ITEMS} 题省略）`, "");
  }

  lines.push("## 未作答", "");
  if (unanswered.length === 0) lines.push("全部题目都已作答。", "");
  else lines.push(`共 ${unanswered.length} 题：${unanswered.slice(0, 60).join(", ")}${unanswered.length > 60 ? " …" : ""}`, "");

  return lines.join("\n");
}
