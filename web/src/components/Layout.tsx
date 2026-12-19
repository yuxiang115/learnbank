import { Link, NavLink, Outlet } from "react-router-dom";
import { useApp } from "../context";
import { BROWSER_ENGINES } from "../runtime/engines";
import type { AnswerStatus, BankSummary } from "../types";
import { StatusDot } from "./Badges";
import { ErrorBoundary } from "./ErrorBoundary";

export function bankStatus(bank: BankSummary): AnswerStatus {
  const c = bank.counts;
  if (c.answered === 0) return "unanswered";
  if (c.incorrect + c.partial > 0) return "partial";
  return "correct";
}

export function Layout() {
  const { home, theme, toggleTheme } = useApp();
  const reviewCount = home?.stats.review ?? 0;

  return (
    <div className="app">
      <aside className="sidebar">
        <Link to="/" className="brand">
          <span className="brand-mark">LB</span>
          <span className="brand-name">LearnBank</span>
        </Link>

        <nav className="nav">
          <NavLink to="/" end className={({ isActive }) => "nav-link" + (isActive ? " active" : "")}>
            书架
          </NavLink>
          <NavLink to="/review" className={({ isActive }) => "nav-link" + (isActive ? " active" : "")}>
            错题本
            {reviewCount > 0 && <span className="nav-count">{reviewCount}</span>}
          </NavLink>
          <NavLink to="/report" className={({ isActive }) => "nav-link" + (isActive ? " active" : "")}>
            学习报告
          </NavLink>
        </nav>

        {home && home.books.length > 0 && (
          <div className="sidebar-section">
            <div className="sidebar-title">书</div>
            {home.books.map((book) => (
              <div key={book.title} className="sidebar-book">
                <div className="sidebar-book-title">{book.title}</div>
                {book.banks.map((bank) => (
                  <NavLink
                    key={bank.id}
                    to={`/bank/${bank.id}`}
                    className={({ isActive }) => "sidebar-chapter" + (isActive ? " active" : "")}
                    title={bank.title}
                  >
                    <StatusDot status={bankStatus(bank)} />
                    <span className="sidebar-chapter-title">{bank.title}</span>
                  </NavLink>
                ))}
              </div>
            ))}
          </div>
        )}

        <div className="sidebar-foot">
          <div className="runtime-list" title="代码题可以在哪里运行">
            <div className="runtime-row">
              <span className="runtime-kind">浏览器</span>
              {Object.values(BROWSER_ENGINES).map((engine) => (
                <span key={engine.id} className="runtime-chip ok" title={engine.note || engine.version}>
                  {engine.label}
                </span>
              ))}
            </div>
            <div className="runtime-row">
              <span className="runtime-kind">本机</span>
              {(home?.runtimes ?? []).map((runtime) => (
                <span
                  key={runtime.id}
                  className={"runtime-chip " + (runtime.available ? "ok" : "off")}
                  title={runtime.available ? (runtime.version ?? "已安装") : "未安装"}
                >
                  {runtime.label.replace(/ \(.*\)$/, "")}
                </span>
              ))}
            </div>
          </div>
          <button type="button" className="theme-toggle" onClick={toggleTheme}>
            {theme === "dark" ? "☀ 浅色" : "☾ 深色"}
          </button>
        </div>
      </aside>
      <main className="main">
        <ErrorBoundary>
          <Outlet />
        </ErrorBoundary>
      </main>
    </div>
  );
}
