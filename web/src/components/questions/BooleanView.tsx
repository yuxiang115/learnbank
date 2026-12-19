import type { BooleanQuestion } from "../../types";
import type { ViewProps } from "./types";

export function BooleanView({ question, answer, onChange, locked, result, reveal }: ViewProps<BooleanQuestion>) {
  const chosen = answer?.value;
  const correct = result ? (result.correctAnswer as boolean) : reveal ? (reveal.correctAnswer as boolean) : null;
  const stateOf = (value: boolean) => {
    if (correct == null) return chosen === value ? "selected" : "";
    if (value === correct) return chosen === value ? "correct" : "missed";
    return chosen === value ? "wrong" : "";
  };
  return (
    <div className="bool-choices">
      {[
        { value: true, label: "正确", icon: "✓" },
        { value: false, label: "错误", icon: "✗" },
      ].map((item) => (
        <button
          key={String(item.value)}
          type="button"
          className={`bool-btn ${stateOf(item.value)}`}
          onClick={() => !locked && onChange({ value: item.value })}
          disabled={locked}
          aria-pressed={chosen === item.value}
        >
          <span className="bool-icon">{item.icon}</span>
          {item.label}
        </button>
      ))}
    </div>
  );
}
