import type { FillQuestion } from "../../types";
import { FillMarkdown } from "../Markdown";
import type { ViewProps } from "./types";

export function FillView({ question, answer, onChange, locked, result, reveal }: ViewProps<FillQuestion>) {
  const values: string[] = answer?.blanks ?? [];
  const graded = result?.detail?.blanks as { input: string; correct: boolean; accept: string[] }[] | undefined;
  const revealed = reveal?.correctAnswer as string[] | undefined;

  const setAt = (index: number, text: string) => {
    const next = [...values];
    while (next.length < question.blanks) next.push("");
    next[index] = text;
    onChange({ blanks: next });
  };

  const renderBlank = (index: number) => {
    if (index >= question.blanks) return null;
    const value = values[index] ?? "";
    let state = "";
    let title: string | undefined;
    if (graded) {
      state = graded[index]?.correct ? "correct" : "wrong";
      if (!graded[index]?.correct) title = `参考答案：${graded[index]?.accept?.[0] ?? ""}`;
    } else if (revealed) {
      state = "missed";
      title = `参考答案：${revealed[index] ?? ""}`;
    }
    return (
      <input
        key={`blank-${index}`}
        className={`blank-input ${state}`}
        value={value}
        onChange={(event) => setAt(index, event.target.value)}
        disabled={locked}
        placeholder={`空 ${index + 1}`}
        title={title}
        aria-label={`第 ${index + 1} 个空`}
        style={{ width: `${Math.max(5, value.length + 2)}ch` }}
        autoComplete="off"
        spellCheck={false}
      />
    );
  };

  return (
    <div className="fill">
      <FillMarkdown text={question.prompt} renderBlank={renderBlank} />
      {graded && graded.some((b) => !b.correct) && (
        <p className="q-note">
          参考答案：{graded.map((b, i) => `(${i + 1}) ${b.accept?.[0] ?? ""}`).join("　")}
        </p>
      )}
    </div>
  );
}
