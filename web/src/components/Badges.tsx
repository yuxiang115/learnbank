import { STATUS_LABELS, TYPE_LABELS } from "../lib/format";
import type { AnswerStatus, GradeStatus, QuestionType } from "../types";

export function TypeBadge({ type }: { type: QuestionType }) {
  return <span className={`type-badge t-${type}`}>{TYPE_LABELS[type]}</span>;
}

export function StatusBadge({ status, score }: { status: AnswerStatus | GradeStatus; score?: number }) {
  const label =
    status === "partial" && score != null && score > 0
      ? `部分正确 ${Math.round(score * 100)}%`
      : (STATUS_LABELS[status] ?? status);
  return <span className={`status-badge s-${status}`}>{label}</span>;
}

export function StatusDot({ status, title }: { status: AnswerStatus; title?: string }) {
  return <span className={`status-dot s-${status}`} title={title ?? STATUS_LABELS[status]} />;
}

export function Difficulty({ level }: { level: number | null }) {
  if (!level) return null;
  return (
    <span className="difficulty" title={`难度 ${level}/5`}>
      {"●".repeat(level)}
      <span className="difficulty-off">{"●".repeat(5 - level)}</span>
    </span>
  );
}

export function ProgressBar({ value, total, tone = "accent" }: { value: number; total: number; tone?: string }) {
  const ratio = total > 0 ? Math.min(1, Math.max(0, value / total)) : 0;
  return (
    <div className={`progress tone-${tone}`} role="progressbar" aria-valuenow={value} aria-valuemax={total}>
      <i style={{ width: `${ratio * 100}%` }} />
    </div>
  );
}
