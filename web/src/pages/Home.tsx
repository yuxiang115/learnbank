import { useState } from "react";
import { Link } from "react-router-dom";
import { ProgressBar, StatusDot } from "../components/Badges";
import { bankStatus } from "../components/Layout";
import { useApp } from "../context";
import { copyText, pct, TYPE_LABELS } from "../lib/format";
import type { BankError, BookGroup, QuestionType } from "../types";

const AGENT_PROMPT =
  "我在用 LearnBank 学习。这是《Go 语言圣经》第 1 章，请帮我出一套题（各种题型都要有，代码题要能直接运行），写进 banks/go-bible/ch01.json，然后运行 npm run bank:check 确认无误。";

function Stat({ label, value, sub, to }: { label: string; value: string | number; sub?: string; to?: string }) {
  const body = (
    <>
      <div className="stat-value">{value}</div>
      <div className="stat-label">{label}</div>
      {sub && <div className="stat-sub">{sub}</div>}
    </>
  );
  return to ? (
    <Link to={to} className="stat link">
      {body}
    </Link>
  ) : (
    <div className="stat">{body}</div>
  );
}

function typeSummary(bank: BookGroup["banks"][number]): string {
  return Object.entries(bank.types)
    .map(([type, n]) => `${TYPE_LABELS[type as QuestionType]} ${n}`)
    .join(" · ");
}

function BookCard({ book }: { book: BookGroup }) {
  const total = book.banks.reduce((n, b) => n + b.counts.total, 0);
  const answered = book.banks.reduce((n, b) => n + b.counts.answered, 0);
  const correct = book.banks.reduce((n, b) => n + b.counts.correct, 0);
  const next = book.banks.find((b) => b.counts.unanswered > 0) ?? book.banks[0];
  return (
    <article className="card book-card">
      <div className="book-head">
        <div>
          <h2 className="book-title">{book.title}</h2>
          {book.author && <div className="book-author">{book.author}</div>}
        </div>
        {next && (
          <Link className="btn primary sm" to={`/run/${next.id}`}>
            {answered === 0 ? "开始学习" : "继续学习"}
          </Link>
        )}
      </div>
      <ProgressBar value={answered} total={total} />
      <div className="book-progress-text">
        已做 {answered}/{total} 题 · 正确率 {pct(answered ? correct / answered : null)}
      </div>
      <div className="chapter-list">
        {book.banks.map((bank) => (
          <Link key={bank.id} to={`/bank/${bank.id}`} className="chapter">
            <StatusDot status={bankStatus(bank)} />
            <div className="chapter-main">
              <div className="chapter-title">{bank.title}</div>
              <div className="chapter-meta">
                {bank.counts.total} 题 · {typeSummary(bank)}
                {bank.counts.answered > 0 ? ` · 正确率 ${pct(bank.counts.accuracy)}` : " · 未开始"}
              </div>
            </div>
            <span className="chapter-count">
              {bank.counts.answered}/{bank.counts.total}
            </span>
          </Link>
        ))}
      </div>
    </article>
  );
}

function BankErrors({ errors }: { errors: BankError[] }) {
  return (
    <section className="card issues">
      <h2 className="issues-title">{errors.length} 个题库文件有错误，暂未加载</h2>
      {errors.map((e) => (
        <div key={e.file} className="issue">
          <div className="issue-file">{e.file}</div>
          <ul>
            {e.errors.slice(0, 5).map((err, i) => (
              <li key={i}>
                <span className="mono">{err.path}</span>：{err.message}
              </li>
            ))}
            {e.errors.length > 5 && <li>…还有 {e.errors.length - 5} 个错误</li>}
          </ul>
        </div>
      ))}
      <p className="q-note">
        让 code agent 运行 <span className="mono">npm run bank:check</span> 可以看到完整错误和修复提示。
      </p>
    </section>
  );
}

function HowTo() {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if (await copyText(AGENT_PROMPT)) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };
  return (
    <section className="card howto">
      <h2>怎么用</h2>
      <ol className="howto-steps">
        <li>把书、章节或想学的主题交给 code agent（Claude Code、MCode、Cursor…）。</li>
        <li>
          它在 <span className="mono">banks/</span> 里写好 JSON 题库，并运行{" "}
          <span className="mono">npm run bank:check</span> 自检；页面会自动刷新。
        </li>
        <li>回到这里做题。代码题可以直接运行、调试，基础语言不用装任何东西。</li>
        <li>
          学完后让 agent 看 <span className="mono">npm run report</span>，它会针对你的错题再出一组题。
        </li>
      </ol>
      <div className="prompt-box">
        <div className="prompt-label">可以直接对 agent 说</div>
        <pre className="prompt-text">{AGENT_PROMPT}</pre>
        <button type="button" className="btn ghost sm" onClick={copy}>
          {copied ? "已复制" : "复制"}
        </button>
      </div>
    </section>
  );
}

export default function Home() {
  const { home, loading, error } = useApp();
  if (loading && !home) {
    return (
      <div className="page">
        <p className="empty">加载中…</p>
      </div>
    );
  }
  if (error) {
    return (
      <div className="page">
        <div className="alert error">{error}</div>
      </div>
    );
  }
  if (!home) return null;
  const { stats } = home;
  const empty = home.books.length === 0 && home.ungrouped.length === 0;

  return (
    <div className="page">
      <header className="page-head">
        <h1>书架</h1>
        <p className="page-sub">
          把书或想学的内容交给 code agent，它把题库写进 <span className="mono">banks/</span>，这里会自动出现。
        </p>
      </header>

      <section className="stats">
        <Stat label="题目总数" value={stats.total} sub={`${home.books.length} 本书`} />
        <Stat label="已作答" value={stats.answered} sub={`${stats.unanswered} 题未做`} />
        <Stat label="正确率" value={pct(stats.accuracy)} sub={`${stats.correct} 题正确`} />
        <Stat label="待复习" value={stats.review} sub="错题与部分正确" to="/review" />
      </section>

      {home.errors.length > 0 && <BankErrors errors={home.errors} />}

      {empty ? (
        <section className="card empty-shelf">
          <h2>书架还是空的</h2>
          <p>还没有题库。按下面的方式让 code agent 出第一套题，页面会自动出现。</p>
        </section>
      ) : (
        <section className="book-grid">
          {home.books.map((book) => (
            <BookCard key={book.title} book={book} />
          ))}
          {home.ungrouped.length > 0 && (
            <BookCard book={{ title: "未归类题库", author: null, banks: home.ungrouped }} />
          )}
        </section>
      )}

      <HowTo />
    </div>
  );
}
