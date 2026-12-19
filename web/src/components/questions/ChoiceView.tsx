import { letter } from "../../lib/format";
import type { ChoiceQuestion } from "../../types";
import { Markdown } from "../Markdown";
import type { ViewProps } from "./types";

export function ChoiceView({ question, answer, onChange, locked, result, reveal }: ViewProps<ChoiceQuestion>) {
  const multi = question.type === "multiple";
  const selected: string[] = multi ? (answer?.choices ?? []) : answer?.choice ? [answer.choice] : [];
  const graded = result?.detail?.options as { id: string; chosen: boolean; correct: boolean }[] | undefined;
  const revealed = reveal?.correctAnswer as string | string[] | undefined;
  const revealedIds = revealed == null ? [] : Array.isArray(revealed) ? revealed : [revealed];

  const toggle = (id: string) => {
    if (locked) return;
    if (multi) {
      onChange({ choices: selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id] });
    } else {
      onChange({ choice: id });
    }
  };

  return (
    <div className="options" role={multi ? "group" : "radiogroup"}>
      {question.options.map((option, index) => {
        const chosen = selected.includes(option.id);
        let state = chosen ? "selected" : "";
        let mark = "";
        if (graded) {
          const info = graded.find((g) => g.id === option.id);
          if (info?.correct && info.chosen) {
            state = "correct";
            mark = "✓";
          } else if (info?.correct) {
            state = "missed";
            mark = "漏选";
          } else if (info?.chosen) {
            state = "wrong";
            mark = "✗";
          }
        } else if (revealedIds.length) {
          if (revealedIds.includes(option.id)) {
            state = chosen ? "correct" : "missed";
            mark = "✓";
          } else if (chosen) {
            state = "wrong";
            mark = "✗";
          }
        }
        return (
          <button
            key={option.id}
            type="button"
            className={`option ${state}`}
            onClick={() => toggle(option.id)}
            disabled={locked}
            aria-pressed={chosen}
          >
            <span className="option-key">{letter(index)}</span>
            <span className="option-text">
              <Markdown>{option.text}</Markdown>
            </span>
            {mark && <span className="option-mark">{mark}</span>}
          </button>
        );
      })}
      {multi && <p className="q-note">多选题：选择所有正确的选项。</p>}
    </div>
  );
}
