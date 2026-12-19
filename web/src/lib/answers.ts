import type { Question } from "../types";

const optionText = (options: { id: string; text: string }[], id: string) =>
  options.find((o) => o.id === id)?.text ?? `选项 ${id}`;

/** Human-readable correct answer for the reveal panel. `correct` has the shape returned by grade(). */
export function describeCorrect(question: Question, correct: any): string {
  if (correct == null) return "";
  switch (question.type) {
    case "single":
      return optionText(question.options, correct);
    case "multiple":
      return (correct as string[]).map((id) => optionText(question.options, id)).join("；");
    case "boolean":
      return correct ? "正确" : "错误";
    case "fill":
      return (correct as string[]).map((text, i) => `(${i + 1}) ${text}`).join("　");
    case "short":
      return correct.sampleAnswer || (correct.rubric ?? []).join("；");
    case "predict":
      return (correct as string[]).join(" 或 ");
    case "match": {
      const rights = new Map(question.rights.map((r) => [r.id, r.text]));
      return question.lefts.map((l) => `${l.text} → ${rights.get(correct[l.id]) ?? "?"}`).join("；");
    }
    default:
      return "";
  }
}

/** Find a line number in a compiler / traceback message that points into the learner's file. */
export function errorLine(stderr: string, language: string): number | null {
  const patterns: Record<string, RegExp[]> = {
    go: [/(?:solution|main)\.go:(\d+):\d+:/],
    python: [/File "(?:solution|main)\.py", line (\d+)/],
    javascript: [/(?:solution|main)\.js:(\d+)/],
    typescript: [/(?:solution|main)\.ts:(\d+)/],
  };
  for (const re of patterns[language] ?? []) {
    const match = re.exec(stderr);
    if (match) return Number(match[1]);
  }
  return null;
}
