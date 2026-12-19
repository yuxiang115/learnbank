import { useMemo, useState } from "react";
import { seededShuffle } from "../../lib/format";
import type { MatchQuestion } from "../../types";
import type { ViewProps } from "./types";

interface GradedPair {
  id: string;
  left: string;
  right: string;
  chosenId: string | null;
  correct: boolean;
}

export function MatchView({ question, answer, onChange, locked, result, reveal }: ViewProps<MatchQuestion>) {
  const mapping: Record<string, string> = answer?.mapping ?? {};
  const [active, setActive] = useState<string | null>(null);
  const rights = useMemo(() => seededShuffle(question.rights, question.id), [question.rights, question.id]);
  const graded = result?.detail?.pairs as GradedPair[] | undefined;
  const revealed = reveal?.correctAnswer as Record<string, string> | undefined;
  const rightText = (id: string | undefined) => question.rights.find((r) => r.id === id)?.text ?? "";
  const ownerOf = (rightId: string) => question.lefts.find((l) => mapping[l.id] === rightId);

  const pair = (leftId: string, rightId: string) => {
    if (locked) return;
    onChange({ mapping: { ...mapping, [leftId]: rightId } });
    setActive(null);
  };
  const clear = (leftId: string) => {
    if (locked) return;
    const next = { ...mapping };
    delete next[leftId];
    onChange({ mapping: next });
  };

  return (
    <div className="match">
      <div className="match-col">
        <div className="match-head">项目</div>
        {question.lefts.map((left) => {
          const chosen = mapping[left.id];
          const g = graded?.find((p) => p.id === left.id);
          const state = g ? (g.correct ? "correct" : "wrong") : revealed ? (revealed[left.id] === chosen ? "correct" : "wrong") : "";
          const expectedId = g ? g.id : revealed?.[left.id];
          return (
            <div key={left.id} className={"match-row " + state}>
              <button
                type="button"
                className={"match-left " + (active === left.id ? "active" : "")}
                onClick={() => !locked && setActive(active === left.id ? null : left.id)}
                disabled={locked}
                aria-pressed={active === left.id}
              >
                {left.text}
              </button>
              <span className="match-arrow">→</span>
              <span className="match-slot">
                {chosen ? (
                  rightText(chosen)
                ) : (
                  <span className="match-empty">{active === left.id ? "在右侧选一个" : "未配对"}</span>
                )}
                {chosen && !locked && (
                  <button type="button" className="match-clear" onClick={() => clear(left.id)} aria-label="取消配对">
                    ×
                  </button>
                )}
              </span>
              {state === "wrong" && <span className="match-fix">应为：{rightText(expectedId)}</span>}
              {state === "correct" && <span className="match-ok">✓</span>}
            </div>
          );
        })}
      </div>
      <div className="match-col">
        <div className="match-head">选项</div>
        {rights.map((right) => {
          const owner = ownerOf(right.id);
          return (
            <button
              key={right.id}
              type="button"
              className={"match-right" + (owner ? " used" : "") + (active ? " pickable" : "")}
              onClick={() => active && pair(active, right.id)}
              disabled={locked}
              title={active ? "配对到左侧选中的项目" : "先点左侧的项目"}
            >
              <span>{right.text}</span>
              {owner && <span className="match-owner">{owner.text}</span>}
            </button>
          );
        })}
      </div>
      <p className="q-note">先点左边的项目，再点右边对应的选项。</p>
    </div>
  );
}
