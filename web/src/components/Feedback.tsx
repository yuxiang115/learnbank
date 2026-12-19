import { describeCorrect } from "../lib/answers";
import type { GradeResult, Question, RevealResult } from "../types";
import { StatusBadge } from "./Badges";
import { Markdown } from "./Markdown";

interface Props {
  question: Question;
  result: GradeResult | null;
  reveal: RevealResult | null;
  /** Reference solution for code questions (from reveal or from a passing submission). */
  solution?: string | null;
  canReveal: boolean;
  onReveal: () => void;
  onSelfGrade?: (correct: boolean) => void;
  busy?: boolean;
}

export function Feedback({ question, result, reveal, solution, canReveal, onReveal, onSelfGrade, busy }: Props) {
  if (!result && !reveal) {
    if (!canReveal) return null;
    return (
      <div className="feedback-actions">
        <button type="button" className="btn ghost sm" onClick={onReveal} disabled={busy}>
          看参考答案
        </button>
      </div>
    );
  }
  const pending = result?.status === "pending";
  const status = result && !pending ? result.status : null;
  const correctText = result ? describeCorrect(question, result.correctAnswer) : describeCorrect(question, reveal?.correctAnswer);
  const explanation = result?.explanation || reveal?.explanation || "";
  const code = reveal?.solution ?? solution ?? null;
  const language = question.type === "code" ? question.language : "";
  const fence = "```";

  return (
    <div className={"feedback " + (status ?? "reveal")}>
      <div className="feedback-head">
        {status ? (
          <StatusBadge status={status} score={result?.score} />
        ) : (
          <span className="status-badge s-reveal">{pending ? "待自评" : "参考答案"}</span>
        )}
        {question.type === "code" && result?.detail?.total != null && (
          <span className="feedback-score">
            通过 {result.detail.passed}/{result.detail.total} 个用例
          </span>
        )}
        {!status && !pending && <span className="feedback-score">已记为「看过答案」，会出现在错题本里</span>}
      </div>

      {pending && onSelfGrade && (
        <div className="self-grade">
          <span>对照参考答案，你答对了吗？</span>
          <button type="button" className="btn sm" onClick={() => onSelfGrade(true)}>
            答对了
          </button>
          <button type="button" className="btn sm" onClick={() => onSelfGrade(false)}>
            没答对
          </button>
        </div>
      )}

      {correctText && question.type !== "code" && (
        <div className="answer-box">
          <div className="answer-title">正确答案</div>
          <Markdown>{correctText}</Markdown>
        </div>
      )}
      {explanation && (
        <div className="explanation">
          <div className="answer-title">解析</div>
          <Markdown>{explanation}</Markdown>
        </div>
      )}
      {code && (
        <div className="answer-box">
          <div className="answer-title">参考代码</div>
          <Markdown>{fence + language + "\n" + code + "\n" + fence}</Markdown>
        </div>
      )}
    </div>
  );
}
