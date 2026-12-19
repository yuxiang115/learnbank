import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { api } from "../api";
import { Difficulty, ProgressBar, StatusBadge, TypeBadge } from "../components/Badges";
import { CodeWorkspace } from "../components/CodeWorkspace";
import { Feedback } from "../components/Feedback";
import { Markdown } from "../components/Markdown";
import { BooleanView } from "../components/questions/BooleanView";
import { ChoiceView } from "../components/questions/ChoiceView";
import { FillView } from "../components/questions/FillView";
import { MatchView } from "../components/questions/MatchView";
import { PredictView } from "../components/questions/PredictView";
import { ShortView } from "../components/questions/ShortView";
import { useApp } from "../context";
import { copyText, pct, plainText, TYPE_LABELS } from "../lib/format";
import { useLocalStorage } from "../lib/storage";
import type { CodeQuestion, GradeResult, Progress, Question, RevealResult, RunOutput } from "../types";

interface DeckItem {
  bankId: string;
  bankTitle: string;
  question: Question;
}

interface Deck {
  title: string;
  backTo: string;
  mode: string;
  items: DeckItem[];
}

interface QState {
  answer: any;
  code: string;
  result: GradeResult | null;
  reveal: RevealResult | null;
  output: RunOutput | null;
  busy: boolean;
  error: string;
  startedAt: number;
}

const keyOf = (item: DeckItem) => item.bankId + "::" + item.question.id;

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

function shuffleList<T>(list: T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Fresh per-question state. With a previous state, the learner's own answer / code is kept for a retry. */
function initialState(item: DeckItem, prev?: QState): QState {
  const draft = item.question.draft;
  const starter = item.question.type === "code" ? (draft?.code ?? item.question.starter) : "";
  return {
    answer: prev ? prev.answer : draft?.answer,
    code: prev ? prev.code : starter,
    result: null,
    reveal: null,
    output: null,
    busy: false,
    error: "",
    startedAt: Date.now(),
  };
}

function hasAnswer(question: Question, answer: any): boolean {
  switch (question.type) {
    case "single":
      return typeof answer?.choice === "string";
    case "multiple":
      return Array.isArray(answer?.choices) && answer.choices.length > 0;
    case "boolean":
      return typeof answer?.value === "boolean";
    case "fill":
      return Array.isArray(answer?.blanks) && answer.blanks.some((b: unknown) => String(b ?? "").trim() !== "");
    case "short":
      return String(answer?.text ?? "").trim() !== "";
    case "predict":
      return String(answer?.output ?? "").trim() !== "";
    case "match":
      return Object.keys(answer?.mapping ?? {}).length > 0;
    default:
      return true;
  }
}

function countStates(items: DeckItem[], states: Record<string, QState>) {
  const counts = { correct: 0, partial: 0, incorrect: 0, unanswered: 0 };
  for (const item of items) {
    const status = states[keyOf(item)]?.result?.status;
    if (status === "correct") counts.correct += 1;
    else if (status === "partial") counts.partial += 1;
    else if (status === "incorrect") counts.incorrect += 1;
    else counts.unanswered += 1;
  }
  return counts;
}

/** A short brief the learner can paste into a code agent to get follow-up questions. */
function agentSummary(deck: Deck, states: Record<string, QState>): string {
  const counts = countStates(deck.items, states);
  const lines = [
    "我在 LearnBank 做了一组题：「" + deck.title + "」（共 " + deck.items.length + " 题）。",
    "结果：正确 " + counts.correct + "，部分正确 " + counts.partial + "，错误 " + counts.incorrect + "，未做 " + counts.unanswered + "。",
  ];
  const wrong = deck.items.filter((item) => states[keyOf(item)]?.result?.status !== "correct");
  if (wrong.length > 0) {
    lines.push("", "没做对的题：");
    for (const item of wrong) {
      lines.push(
        "- [" + TYPE_LABELS[item.question.type] + "] " + plainText(item.question.prompt, 60) + "（" + item.bankId + " / " + item.question.id + "）",
      );
    }
    lines.push(
      "",
      "请针对这些题再出一组巩固题（题型多样，代码题要能直接运行），写进 banks/ 下的新 JSON 文件，并运行 npm run bank:check 确认无误。",
    );
  }
  return lines.join("\n");
}

function QuestionView(props: {
  question: Question;
  answer: any;
  onChange: (answer: any) => void;
  locked: boolean;
  result: GradeResult | null;
  reveal: RevealResult | null;
}) {
  const view = props as any;
  switch (props.question.type) {
    case "single":
    case "multiple":
      return <ChoiceView {...view} />;
    case "boolean":
      return <BooleanView {...view} />;
    case "fill":
      return <FillView {...view} />;
    case "short":
      return <ShortView {...view} />;
    case "predict":
      return <PredictView {...view} />;
    case "match":
      return <MatchView {...view} />;
    default:
      return null;
  }
}

function CodeInfo({ question }: { question: CodeQuestion }) {
  const [open, setOpen] = useState(true);
  return (
    <div className="code-info">
      <div className="info-title">
        <strong>{question.mode === "fix" ? "修复 Bug" : "编写代码"}</strong>
        <span className="chip">{question.language}</span>
        <span className="chip">限时 {question.timeLimitMs} ms</span>
        {question.hiddenCount > 0 && <span className="chip">隐藏用例 {question.hiddenCount}</span>}
        <div className="spacer" />
        <button type="button" className="btn ghost sm" onClick={() => setOpen(!open)}>
          {open ? "收起用例" : "查看用例"}
        </button>
      </div>
      {question.bugHint && <p className="q-note">{question.bugHint}</p>}
      {question.usesHarness && (
        <p className="q-note">题目自带驱动代码：它读取标准输入并调用你写的函数（见「驱动代码」标签页）。</p>
      )}
      {open && (
        <table className="tests-table">
          <thead>
            <tr>
              <th>用例</th>
              <th>输入（stdin）</th>
              <th>期望输出</th>
            </tr>
          </thead>
          <tbody>
            {question.tests.map((test, index) => (
              <tr key={index} className="test-row">
                <td className="test-name">{test.name}</td>
                <td>
                  <pre className="test-io">{test.stdin === "" ? "（空）" : test.stdin}</pre>
                </td>
                <td>
                  <pre className="test-io">{test.expected}</pre>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function ResultView({
  deck,
  states,
  onJump,
  onRetryWrong,
  onRestart,
}: {
  deck: Deck;
  states: Record<string, QState>;
  onJump: (index: number) => void;
  onRetryWrong: () => void;
  onRestart: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const counts = countStates(deck.items, states);
  const total = deck.items.length;
  const wrong = total - counts.correct;
  const copy = async () => {
    if (await copyText(agentSummary(deck, states))) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };
  return (
    <div className="page">
      <header className="page-head">
        <div className="crumbs">
          <Link to={deck.backTo}>← {deck.title}</Link>
        </div>
        <h1>本轮结果</h1>
      </header>
      <section className="card result">
        <div className="result-summary">
          <div className="result-score">
            <div className="result-number">{pct(total ? counts.correct / total : null)}</div>
            <div className="result-label">正确率</div>
          </div>
          <div className="result-counts">
            <span className="status-badge s-correct">正确 {counts.correct}</span>
            <span className="status-badge s-partial">部分正确 {counts.partial}</span>
            <span className="status-badge s-incorrect">错误 {counts.incorrect}</span>
            <span className="status-badge s-unanswered">未做 {counts.unanswered}</span>
          </div>
        </div>
        <ProgressBar value={counts.correct} total={total} />
        <div className="actions">
          <button type="button" className="btn primary" onClick={onRetryWrong} disabled={wrong === 0}>
            重做没做对的（{wrong}）
          </button>
          <button type="button" className="btn" onClick={onRestart}>
            再来一轮
          </button>
          <button type="button" className="btn ghost" onClick={copy}>
            {copied ? "已复制" : "复制结果给 Agent"}
          </button>
          <div className="spacer" />
          <Link className="btn ghost" to={deck.backTo}>
            返回
          </Link>
        </div>
        <div className="result-detail">
          {deck.items.map((item, index) => {
            const state = states[keyOf(item)];
            return (
              <button key={keyOf(item)} type="button" className="result-item" onClick={() => onJump(index)}>
                <span className="q-index">{index + 1}</span>
                <TypeBadge type={item.question.type} />
                <span className="q-text">{plainText(item.question.prompt, 80)}</span>
                {state?.reveal && !state.result && <span className="chip">看过答案</span>}
                <StatusBadge status={state?.result ? state.result.status : "unanswered"} score={state?.result?.score} />
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}

export default function Runner() {
  const splat = useParams()["*"] ?? "";
  const bankId = splat && splat !== "review" ? splat : null;
  const [params] = useSearchParams();
  const filter = params.get("filter");
  const shuffle = params.get("shuffle") === "1";
  const start = params.get("start");

  const { home, refresh, theme } = useApp();
  const [deck, setDeck] = useState<Deck | null>(null);
  const [states, setStates] = useState<Record<string, QState>>({});
  const [pos, setPos] = useState(0);
  const [finished, setFinished] = useState(false);
  const [error, setError] = useState("");
  const [hintOpen, setHintOpen] = useState(false);
  const [instant, setInstant] = useLocalStorage("lb.instant", false);
  const draftTimers = useRef<Record<string, number>>({});
  const roundStart = useRef(Date.now());

  const load = useCallback(async () => {
    setError("");
    try {
      let items: DeckItem[] = [];
      let title = "错题复习";
      let backTo = "/review";
      let mode = "review";
      if (bankId) {
        const data = await api.bank(bankId);
        let questions = [...data.questions];
        if (filter === "todo") questions = questions.filter((q) => q.progress.status === "unanswered");
        if (filter === "wrong") {
          questions = questions.filter((q) => q.progress.status === "incorrect" || q.progress.status === "partial");
        }
        if (shuffle) questions = shuffleList(questions);
        if (start) {
          // Start at the chosen question and continue in order to the end (with shuffle: it goes first).
          const index = questions.findIndex((q) => q.id === start);
          if (index > 0) {
            questions = shuffle
              ? [questions[index], ...questions.slice(0, index), ...questions.slice(index + 1)]
              : questions.slice(index);
          } else if (index < 0) {
            const picked = data.questions.find((q) => q.id === start);
            if (picked) questions = [picked, ...questions];
          }
        }
        items = questions.map((question) => ({ bankId: data.bank.id, bankTitle: data.bank.title, question }));
        title = data.bank.title;
        backTo = "/bank/" + data.bank.id;
        mode = filter === "todo" ? "todo" : filter === "wrong" ? "wrong" : shuffle ? "shuffle" : "practice";
      } else {
        const data = await api.review();
        // Review items carry their progress next to the question; the runner expects it on the question.
        items = data.items.map((item) => ({
          bankId: item.bankId,
          bankTitle: item.bankTitle,
          question: { ...item.question, progress: item.progress, draft: null },
        }));
      }
      setDeck({ title, backTo, mode, items });
      setStates(Object.fromEntries(items.map((item) => [keyOf(item), initialState(item)])));
      setPos(0);
      setFinished(false);
      setHintOpen(false);
      roundStart.current = Date.now();
    } catch (e) {
      setError(message(e));
    }
  }, [bankId, filter, shuffle, start]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(
    () => () => {
      Object.values(draftTimers.current).forEach((timer) => window.clearTimeout(timer));
    },
    [],
  );

  const patch = useCallback((key: string, next: Partial<QState>) => {
    setStates((prev) => (prev[key] ? { ...prev, [key]: { ...prev[key], ...next } } : prev));
  }, []);

  const syncProgress = useCallback((key: string, progress: Progress) => {
    setDeck((prev) =>
      prev
        ? {
            ...prev,
            items: prev.items.map((item) => (keyOf(item) === key ? { ...item, question: { ...item.question, progress } } : item)),
          }
        : prev,
    );
  }, []);

  const saveDraft = useCallback((item: DeckItem, draft: { code?: string; answer?: unknown }) => {
    const key = keyOf(item);
    window.clearTimeout(draftTimers.current[key]);
    draftTimers.current[key] = window.setTimeout(() => {
      void api.saveDraft(item.bankId, item.question.id, draft).catch(() => {});
    }, 800);
  }, []);

  const current = deck && !finished ? (deck.items[pos] ?? null) : null;
  const state = current ? states[keyOf(current)] : undefined;

  const finish = useCallback(() => {
    if (!deck) return;
    const counts = countStates(deck.items, states);
    void api
      .session({
        bankId: deck.mode === "review" ? null : (deck.items[0]?.bankId ?? null),
        mode: deck.mode,
        startedAt: new Date(roundStart.current).toISOString(),
        finishedAt: new Date().toISOString(),
        total: deck.items.length,
        correct: counts.correct,
        partial: counts.partial,
        incorrect: counts.incorrect,
      })
      .catch(() => {});
    roundStart.current = Date.now();
    setFinished(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [deck, states]);

  const jump = useCallback((index: number) => {
    setFinished(false);
    setPos(index);
    setHintOpen(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const go = useCallback(
    (delta: number) => {
      if (!deck || finished) return;
      const next = pos + delta;
      if (next < 0) return;
      if (next >= deck.items.length) {
        finish();
        return;
      }
      jump(next);
    },
    [deck, finished, pos, finish, jump],
  );

  const submit = useCallback(
    async (override?: unknown) => {
      if (!current || !state || state.busy || state.result) return;
      const answer = override !== undefined ? override : state.answer;
      const key = keyOf(current);
      if (!hasAnswer(current.question, answer)) {
        patch(key, { error: "先填写答案再提交。" });
        return;
      }
      patch(key, { busy: true, error: "" });
      try {
        const result = await api.answer(current.bankId, current.question.id, answer, Date.now() - state.startedAt);
        patch(key, { result, busy: false });
        syncProgress(key, result.progress);
        void refresh();
      } catch (e) {
        patch(key, { busy: false, error: message(e) });
      }
    },
    [current, state, patch, syncProgress, refresh],
  );

  const reveal = useCallback(async () => {
    if (!current || !state || state.busy) return;
    const key = keyOf(current);
    patch(key, { busy: true, error: "" });
    try {
      const result = await api.reveal(current.bankId, current.question.id);
      patch(key, { reveal: result, busy: false });
      syncProgress(key, result.progress);
      void refresh();
    } catch (e) {
      patch(key, { busy: false, error: message(e) });
    }
  }, [current, state, patch, syncProgress, refresh]);

  const selfGrade = useCallback(
    async (correct: boolean) => {
      if (!current || !state) return;
      const key = keyOf(current);
      patch(key, { busy: true, error: "" });
      try {
        const result = await api.answer(
          current.bankId,
          current.question.id,
          { selfGrade: correct ? "correct" : "incorrect" },
          Date.now() - state.startedAt,
        );
        patch(key, { result, busy: false });
        syncProgress(key, result.progress);
        void refresh();
      } catch (e) {
        patch(key, { busy: false, error: message(e) });
      }
    },
    [current, state, patch, syncProgress, refresh],
  );

  const retry = useCallback(() => {
    if (!current) return;
    patch(keyOf(current), { result: null, reveal: null, output: null, error: "", startedAt: Date.now() });
  }, [current, patch]);

  const onAnswer = useCallback(
    (value: unknown) => {
      if (!current || !state) return;
      patch(keyOf(current), { answer: value, error: "" });
      saveDraft(current, { answer: value });
      if (instant && (current.question.type === "single" || current.question.type === "boolean")) void submit(value);
    },
    [current, state, patch, saveDraft, instant, submit],
  );

  const restart = useCallback(
    (items: DeckItem[]) => {
      if (!deck || items.length === 0) return;
      const next: Record<string, QState> = {};
      for (const item of items) next[keyOf(item)] = initialState(item, states[keyOf(item)]);
      setDeck({ ...deck, items });
      setStates(next);
      setPos(0);
      setFinished(false);
      setHintOpen(false);
      roundStart.current = Date.now();
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    [deck, states],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!current) return;
      const target = event.target as HTMLElement | null;
      if (event.altKey && event.key === "ArrowRight") {
        event.preventDefault();
        go(1);
      } else if (event.altKey && event.key === "ArrowLeft") {
        event.preventDefault();
        go(-1);
      } else if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
        // The code editor has its own run / submit shortcuts.
        if (target?.closest?.(".cm-host")) return;
        event.preventDefault();
        if (current.question.type !== "code") void submit();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [current, go, submit]);

  if (error) {
    return (
      <div className="page">
        <div className="alert error">{error}</div>
        <Link to="/">← 回到书架</Link>
      </div>
    );
  }
  if (!deck) {
    return (
      <div className="page">
        <p className="empty">加载中…</p>
      </div>
    );
  }
  if (deck.items.length === 0) {
    return (
      <div className="page">
        <section className="card empty-shelf">
          <h2>{deck.mode === "review" ? "错题本是空的" : "这个筛选下没有题目"}</h2>
          <p>{deck.mode === "review" ? "去做几道题吧。" : "换个筛选条件，或者直接开始练习。"}</p>
          <Link className="btn" to={deck.backTo}>
            返回
          </Link>
        </section>
      </div>
    );
  }
  if (finished) {
    return (
      <ResultView
        deck={deck}
        states={states}
        onJump={jump}
        onRetryWrong={() => restart(deck.items.filter((item) => states[keyOf(item)]?.result?.status !== "correct"))}
        onRestart={() => restart(deck.items)}
      />
    );
  }
  if (!current || !state) return null;

  const question = current.question;
  const isCode = question.type === "code";
  const locked = !isCode && state.result !== null;
  const pending = state.result?.status === "pending";

  return (
    <div className="runner">
      <div className="runner-top">
        <div className="runner-title">
          <Link to={deck.backTo} className="runner-back">
            ← {deck.title}
          </Link>
          <span className="chip">
            {pos + 1} / {deck.items.length}
          </span>
          {deck.mode === "review" && <span className="chip">{current.bankTitle}</span>}
        </div>
        <div className="dots" role="tablist" aria-label="题目导航">
          {deck.items.map((item, index) => {
            const itemState = states[keyOf(item)];
            const status = itemState?.result
              ? itemState.result.status
              : itemState?.reveal
                ? "reveal"
                : "todo";
            return (
              <button
                key={keyOf(item)}
                type="button"
                role="tab"
                aria-selected={index === pos}
                aria-label={"第 " + (index + 1) + " 题"}
                title={"第 " + (index + 1) + " 题"}
                className={"dot s-" + status + (index === pos ? " current" : "")}
                onClick={() => jump(index)}
              />
            );
          })}
        </div>
        <label className="toggle" title="单选和判断题选中后立即判分">
          <input type="checkbox" checked={instant} onChange={(event) => setInstant(event.target.checked)} />
          即时反馈
        </label>
      </div>

      <div className={"runner-body" + (isCode ? " wide" : "")}>
        <article className="card q-card">
          <div className="q-head">
            <span className="q-id">{pos + 1}</span>
            <TypeBadge type={question.type} />
            <Difficulty level={question.difficulty} />
            {question.points != null && <span className="chip">{question.points} 分</span>}
            {question.tags.map((tag) => (
              <span key={tag} className="tag">
                {tag}
              </span>
            ))}
            <div className="spacer" />
            {question.progress.attempts > 0 && <StatusBadge status={question.progress.status} />}
          </div>

          {question.type !== "fill" && (
            <div className="q-prompt">
              <Markdown>{question.prompt}</Markdown>
            </div>
          )}

          {question.hint && (
            <>
              <button type="button" className="btn ghost sm q-hint" onClick={() => setHintOpen(!hintOpen)}>
                {hintOpen ? "收起提示" : "提示"}
              </button>
              {hintOpen && (
                <div className="hint-box">
                  <Markdown>{question.hint}</Markdown>
                </div>
              )}
            </>
          )}

          {isCode ? (
            <>
              <CodeInfo question={question as CodeQuestion} />
              <CodeWorkspace
                key={keyOf(current)}
                bankId={current.bankId}
                question={question as CodeQuestion}
                code={state.code}
                onCodeChange={(code) => patch(keyOf(current), { code })}
                output={state.output}
                onOutput={(output) => patch(keyOf(current), { output })}
                onGraded={(result) => {
                  patch(keyOf(current), { result });
                  syncProgress(keyOf(current), result.progress);
                  void refresh();
                }}
                onDraft={(code) => saveDraft(current, { code })}
                dark={theme === "dark"}
                runtimes={home?.runtimes ?? []}
                startedAt={state.startedAt}
              />
            </>
          ) : (
            <QuestionView
              question={question}
              answer={state.answer}
              onChange={onAnswer}
              locked={locked}
              result={state.result}
              reveal={state.reveal}
            />
          )}

          {state.error && <div className="alert error">{state.error}</div>}

          <div className="q-actions">
            {!isCode && !locked && (
              <button type="button" className="btn primary" onClick={() => void submit()} disabled={state.busy}>
                {state.busy ? "判分中…" : "提交答案"}
              </button>
            )}
            {!isCode && !locked && !state.reveal && (
              <button type="button" className="btn ghost" onClick={() => void reveal()} disabled={state.busy}>
                看参考答案
              </button>
            )}
            {!isCode && !locked && state.reveal && (
              <button type="button" className="btn" onClick={retry}>
                收起答案
              </button>
            )}
            {(locked || (isCode && state.result !== null)) && !pending && (
              <button type="button" className="btn" onClick={retry}>
                重做
              </button>
            )}
            <span className="q-note">
              {isCode ? "代码题用「提交」判分（Ctrl+Shift+Enter）" : "Ctrl+Enter 提交 · Alt+←/→ 切换题目"}
            </span>
          </div>

          <Feedback
            question={question}
            result={state.result}
            reveal={state.reveal}
            solution={state.output?.solution ?? null}
            canReveal={false}
            onReveal={() => void reveal()}
            onSelfGrade={(correct) => void selfGrade(correct)}
            busy={state.busy}
          />
        </article>

        <div className="nav-buttons">
          <button type="button" className="btn" onClick={() => go(-1)} disabled={pos === 0}>
            ← 上一题
          </button>
          <span className="nav-hint">Alt+← / →</span>
          <button type="button" className="btn primary" onClick={() => go(1)}>
            {pos === deck.items.length - 1 ? "查看结果" : "下一题 →"}
          </button>
        </div>
      </div>
    </div>
  );
}
