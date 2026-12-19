import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { copyText } from "../lib/format";

export default function Report() {
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    try {
      setText(await api.report());
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const copy = async () => {
    if (await copyText(text)) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <div className="page">
      <header className="page-head">
        <h1>学习报告</h1>
        <p className="page-sub">
          把这段内容发给 code agent，它就知道你哪里没掌握，可以针对性地再出题。内容与{" "}
          <span className="mono">npm run report</span> 相同。
        </p>
        <div className="actions">
          <button type="button" className="btn primary" onClick={copy} disabled={!text}>
            {copied ? "已复制" : "复制报告"}
          </button>
          <button type="button" className="btn ghost" onClick={load}>
            刷新
          </button>
        </div>
      </header>
      {error && <div className="alert error">{error}</div>}
      <pre className="card report-pre">{text || "加载中…"}</pre>
    </div>
  );
}
