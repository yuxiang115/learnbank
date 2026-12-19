import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { StatusBadge, TypeBadge } from "../components/Badges";
import { formatRelative, plainText } from "../lib/format";
import type { ReviewItem } from "../types";

export default function Review() {
  const [items, setItems] = useState<ReviewItem[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api
      .review()
      .then((data) => setItems(data.items))
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  if (error) {
    return (
      <div className="page">
        <div className="alert error">{error}</div>
      </div>
    );
  }
  if (!items) {
    return (
      <div className="page">
        <p className="empty">加载中…</p>
      </div>
    );
  }

  return (
    <div className="page">
      <header className="page-head">
        <h1>错题本</h1>
        <p className="page-sub">做错、只对了一部分、或看过参考答案的题目都会收在这里。重新做对一次就会移出。</p>
        {items.length > 0 && (
          <div className="actions">
            <Link className="btn primary" to="/run/review">
              开始复习（{items.length} 题）
            </Link>
          </div>
        )}
      </header>

      {items.length === 0 ? (
        <section className="card empty-shelf">
          <h2>错题本是空的</h2>
          <p>去书架上做几道题吧。</p>
          <Link className="btn" to="/">
            回到书架
          </Link>
        </section>
      ) : (
        <div className="card q-list">
          {items.map((item) => (
            <Link
              key={`${item.bankId}::${item.question.id}`}
              to={`/run/${item.bankId}?start=${encodeURIComponent(item.question.id)}`}
              className="q-row"
            >
              <TypeBadge type={item.question.type} />
              <span className="q-text">{plainText(item.question.prompt)}</span>
              <span className="q-bank">{item.bankTitle}</span>
              <span className="q-status">
                <StatusBadge status={item.progress.status} />
                <span className="q-attempts">{formatRelative(item.lastAt)}</span>
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
