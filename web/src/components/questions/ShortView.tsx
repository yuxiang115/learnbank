import type { ShortQuestion } from "../../types";
import { Markdown } from "../Markdown";
import type { ViewProps } from "./types";

export function ShortView({ question, answer, onChange, locked, result, reveal }: ViewProps<ShortQuestion>) {
  const text: string = answer?.text ?? "";
  const items = (result?.detail?.items ?? []) as { label: string; hit: boolean; matched: string | null }[];
  const sample: string = result?.correctAnswer?.sampleAnswer || reveal?.correctAnswer?.sampleAnswer || "";
  const needsSelfGrade = Boolean(result?.detail?.needsSelfGrade);
  return (
    <div className="short">
      <textarea
        className="short-input"
        value={text}
        onChange={(event) => onChange({ text: event.target.value })}
        disabled={locked}
        placeholder="用自己的话作答…"
        rows={5}
      />
      {items.length > 0 && (
        <div className="rubric">
          <div className="rubric-title">评分点</div>
          {items.map((item, index) => (
            <div key={index} className={`rubric-item ${item.hit ? "hit" : "miss"}`}>
              <span className="rubric-mark">{item.hit ? "✓" : "○"}</span>
              {item.label}
            </div>
          ))}
        </div>
      )}
      {sample && (locked || reveal) && (
        <div className="answer-box">
          <div className="answer-title">参考答案</div>
          <Markdown>{sample}</Markdown>
          {needsSelfGrade && <p className="q-note">这道题没有设定评分点，请对照参考答案自评。</p>}
        </div>
      )}
    </div>
  );
}
