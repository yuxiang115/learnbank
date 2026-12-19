import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../api";
import { Difficulty, ProgressBar, StatusBadge, TypeBadge } from "../components/Badges";
import { useApp } from "../context";
import { formatRelative, pct, plainText, TYPE_LABELS } from "../lib/format";
import type { AnswerStatus, BankData, QuestionType } from "../types";

type Filter = "all" | "todo" | "wrong" | "done";

const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "全部" },
  { id: "todo", label: "未做" },
  { id: "wrong", label: "错题" },
  { id: "done", label: "已掌握" },
];

function matches(filter: Filter, status: AnswerStatus): boolean {
  switch (filter) {
    case "todo":
      return status === "unanswered";
    case "wrong":
      return status === "incorrect" || status === "partial";
    case "done":
      return status === "correct";
    default:
      return true;
  }
}

export default function BankPage() {
  const bankId = useParams()["*"] ?? "";
  const navigate = useNavigate();
  const { refresh } = useApp();
  const [data, setData] = useState<BankData | null>(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [showWarnings, setShowWarnings] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await api.bank(bankId));
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [bankId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (error) {
    return (
      <div className="page">
        <div className="alert error">{error}</div>
        <Link to="/">← 回到书架</Link>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="page">
        <p className="empty">加载中…</p>
      </div>
    );
  }

  const { bank, questions } = data;
  const total = questions.length;
  const todo = questions.filter((q) => q.progress.status === "unanswered").length;
  const wrong = questions.filter((q) => matches("wrong", q.progress.status)).length;
  const correct = questions.filter((q) => q.progress.status === "correct").length;
  const answered = total - todo;
  const visible = questions.filter((q) => matches(filter, q.progress.status));
  const types = Object.entries(
    questions.reduce<Record<string, number>>((acc, q) => {
      acc[q.type] = (acc[q.type] ?? 0) + 1;
      return acc;
    }, {}),
  );

  const reset = async () => {
    if (!window.confirm("清空这个题库的作答记录和代码草稿？")) return;
    await api.reset(bankId);
    await load();
    await refresh();
  };

  return (
    <div className="page">
      <header className="page-head">
        <div className="crumbs">
          <Link to="/">书架</Link>
          {bank.source.book && (
            <>
              <span>/</span>
              <span>{bank.source.book}</span>
            </>
          )}
        </div>
        <h1>{bank.title}</h1>
        {bank.description && <p className="page-sub">{bank.description}</p>}
        <div className="meta-row">
          <span className="chip">{total} 题</span>
          {bank.estimatedMinutes && <span className="chip">约 {bank.estimatedMinutes} 分钟</span>}
          {bank.language && <span className="chip">{bank.language}</span>}
          {types.map(([type, n]) => (
            <span key={type} className="chip">
              {TYPE_LABELS[type as QuestionType]} {n}
            </span>
          ))}
          {bank.tags.map((tag) => (
            <span key={tag} className="tag">
              {tag}
            </span>
          ))}
        </div>
        <div className="bank-progress">
          <ProgressBar value={answered} total={total} />
          <span>
            已做 {answered}/{total} · 正确率 {pct(answered ? correct / answered : null)}
          </span>
        </div>
        <div className="actions">
          <button type="button" className="btn primary" onClick={() => navigate(`/run/${bankId}`)}>
            {answered === 0 ? "开始练习" : "继续练习"}
          </button>
          <button type="button" className="btn" onClick={() => navigate(`/run/${bankId}?filter=todo`)} disabled={todo === 0}>
            只做未做的（{todo}）
          </button>
          <button type="button" className="btn" onClick={() => navigate(`/run/${bankId}?filter=wrong`)} disabled={wrong === 0}>
            只练错题（{wrong}）
          </button>
          <button type="button" className="btn ghost" onClick={() => navigate(`/run/${bankId}?shuffle=1`)}>
            随机练习
          </button>
          <div className="spacer" />
          <button type="button" className="btn ghost danger" onClick={reset}>
            重置进度
          </button>
        </div>
      </header>

      {bank.warnings.length > 0 && (
        <section className="card warnings">
          <button type="button" className="warnings-toggle" onClick={() => setShowWarnings(!showWarnings)}>
            {showWarnings ? "收起" : "查看"} {bank.warnings.length} 条题库改进建议
          </button>
          {showWarnings && (
            <ul>
              {bank.warnings.map((w, i) => (
                <li key={i}>
                  <span className="mono">{w.path}</span>：{w.message}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <div className="filters" role="tablist">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            role="tab"
            aria-selected={filter === f.id}
            className={"filter " + (filter === f.id ? "on" : "")}
            onClick={() => setFilter(f.id)}
          >
            {f.label}
            <span className="filter-count">{questions.filter((q) => matches(f.id, q.progress.status)).length}</span>
          </button>
        ))}
      </div>

      <div className="card q-list">
        {visible.length === 0 ? (
          <p className="empty">这个筛选下没有题目。</p>
        ) : (
          visible.map((q) => {
            const number = questions.indexOf(q) + 1;
            return (
              <Link key={q.id} to={`/run/${bankId}?start=${encodeURIComponent(q.id)}`} className="q-row">
                <span className="q-index">{number}</span>
                <TypeBadge type={q.type} />
                <span className="q-text">{plainText(q.prompt)}</span>
                <span className="q-tags">
                  {q.tags.slice(0, 3).map((tag) => (
                    <span key={tag} className="tag">
                      {tag}
                    </span>
                  ))}
                </span>
                <Difficulty level={q.difficulty} />
                <span className="q-status">
                  <StatusBadge status={q.progress.status} />
                  {q.progress.attempts > 0 && <span className="q-attempts">{formatRelative(q.progress.lastAt)}</span>}
                </span>
              </Link>
            );
          })
        )}
      </div>
    </div>
  );
}
