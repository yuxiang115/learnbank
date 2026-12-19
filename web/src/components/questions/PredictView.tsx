import type { PredictQuestion } from "../../types";
import { Markdown } from "../Markdown";
import type { ViewProps } from "./types";

export function PredictView({ question, answer, onChange, locked, result, reveal }: ViewProps<PredictQuestion>) {
  const expected: string[] | null = result
    ? (result.correctAnswer as string[])
    : reveal
      ? (reveal.correctAnswer as string[])
      : null;
  const state = result ? (result.status === "correct" ? "correct" : "wrong") : "";
  const fence = "```";
  const source = fence + question.language + "\n" + question.code + "\n" + fence;

  return (
    <div className="predict">
      <Markdown className="code-only">{source}</Markdown>
      <label className="field-label" htmlFor={"predict-" + question.id}>
        这段代码的输出是：
      </label>
      <textarea
        id={"predict-" + question.id}
        className={"predict-output " + state}
        value={answer?.output ?? ""}
        onChange={(event) => onChange({ output: event.target.value })}
        disabled={locked}
        placeholder="按实际输出填写，一行一行写；末尾的空行可以忽略"
        rows={4}
        spellCheck={false}
      />
      {expected && state !== "correct" && (
        <div className="answer-box">
          <div className="answer-title">期望输出</div>
          <pre className="code-block">
            <code>{expected[0]}</code>
          </pre>
        </div>
      )}
    </div>
  );
}
