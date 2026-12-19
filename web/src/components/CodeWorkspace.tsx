import { useRef, useState } from "react";
import { api } from "../api";
import { errorLine } from "../lib/answers";
import { formatDuration } from "../lib/format";
import { useLocalStorage } from "../lib/storage";
import { runInBrowser } from "../runtime/client";
import { BROWSER_ENGINES, chooseEngine } from "../runtime/engines";
import type { CodeQuestion, EnginePref, GradeResult, LocalRuntime, RunOutput, TestResult } from "../types";
import { CodeEditor, type CodeEditorHandle } from "./CodeEditor";

type Mode = "run" | "submit" | "custom";
type Tab = "tests" | "custom" | "harness";

interface Props {
  bankId: string;
  question: CodeQuestion;
  code: string;
  onCodeChange: (code: string) => void;
  output: RunOutput | null;
  onOutput: (output: RunOutput | null) => void;
  onGraded: (result: GradeResult) => void;
  onDraft: (code: string) => void;
  dark: boolean;
  runtimes: LocalRuntime[];
  startedAt: number;
}

function splitLines(text: string): string[] {
  const out = text.replace(/\r\n?/g, "\n").split("\n");
  if (out.length > 1 && out[out.length - 1] === "") out.pop();
  return out;
}

/** Expected vs actual output, line by line; differing lines are highlighted. */
function OutputDiff({ expected, actual }: { expected: string; actual: string }) {
  const e = splitLines(expected);
  const a = splitLines(actual);
  const rows = Math.max(e.length, a.length, 1);
  const at = (list: string[], index: number) => (list[index] === undefined ? "" : list[index]);
  const render = (list: string[]) =>
    Array.from({ length: rows }, (_, i) => {
      const same = at(e, i) === at(a, i);
      const value = at(list, i);
      return (
        <div key={i} className={"diff-line " + (same ? "same" : "diff")}>
          {value === "" ? "\u00a0" : value}
        </div>
      );
    });
  return (
    <div className="diff">
      <div className="diff-col">
        <div className="diff-head">期望输出</div>
        <pre className="diff-pre">{render(e)}</pre>
      </div>
      <div className="diff-col">
        <div className="diff-head">实际输出</div>
        <pre className="diff-pre">{render(a)}</pre>
      </div>
    </div>
  );
}

function CaseDetail({ result }: { result: TestResult }) {
  const state = result.pass === true ? "pass" : result.pass === false ? "fail" : "none";
  return (
    <div className="case-detail">
      <div className="case-title">
        <span className={"case-state " + state}>
          {result.pass === true ? "通过" : result.pass === false ? "未通过" : "已运行"}
        </span>
        <strong>{result.name}</strong>
        {result.hidden && <span className="chip">隐藏用例</span>}
        <span className="case-meta">
          {formatDuration(result.durationMs)}
          {result.exitCode != null && result.exitCode !== 0 ? ` · 退出码 ${result.exitCode}` : ""}
        </span>
      </div>
      {result.timedOut && (
        <div className="alert warn">运行超时：程序没有在规定时间内结束。请检查是否有死循环或阻塞的读取。</div>
      )}
      <div className="io-label">输入</div>
      <pre className="io-block">{result.stdin === "" ? "（空）" : result.stdin}</pre>
      {result.expected != null ? (
        <OutputDiff expected={result.expected} actual={result.actual} />
      ) : (
        <>
          <div className="io-label">输出</div>
          <pre className="io-block">{result.actual === "" ? "（无输出）" : result.actual}</pre>
        </>
      )}
      {result.stderr && (
        <>
          <div className="io-label">错误输出（stderr）</div>
          <pre className="io-block stderr">{result.stderr}</pre>
        </>
      )}
    </div>
  );
}

export function CodeWorkspace({
  bankId,
  question,
  code,
  onCodeChange,
  output,
  onOutput,
  onGraded,
  onDraft,
  dark,
  runtimes,
  startedAt,
}: Props) {
  const [pref, setPref] = useLocalStorage<EnginePref>(`lb.engine.${question.language}`, "auto");
  const wanted: EnginePref = question.engine === "auto" ? pref : question.engine;
  const choice = chooseEngine(question.language, wanted, runtimes);
  const local = runtimes.find((r) => r.id === question.language);
  const browserInfo = BROWSER_ENGINES[question.language];

  const [running, setRunning] = useState<Mode | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Tab>("tests");
  const [selected, setSelected] = useState(0);
  const [customInput, setCustomInput] = useState("");
  const editor = useRef<CodeEditorHandle>(null);
  const draftTimer = useRef<number>();
  const disabled = running !== null || choice.engine === "none";

  const handleCode = (value: string) => {
    onCodeChange(value);
    window.clearTimeout(draftTimer.current);
    draftTimer.current = window.setTimeout(() => onDraft(value), 700);
  };

  const finish = (mode: Mode, next: RunOutput) => {
    onOutput(next);
    setTab(mode === "custom" ? "custom" : "tests");
    if (next.results.length) {
      const firstBad = next.results.findIndex((r) => r.pass === false);
      setSelected(firstBad >= 0 ? firstBad : 0);
    }
    if (mode === "submit" && next.graded && next.progress) {
      onGraded({
        status: next.graded.status,
        score: next.graded.score,
        detail: { passed: next.passed, total: next.total },
        correctAnswer: null,
        explanation: next.explanation ?? "",
        progress: next.progress,
      });
    }
  };

  const execute = async (mode: Mode) => {
    if (disabled) return;
    setRunning(mode);
    setStatus("");
    setError("");
    const durationMs = Date.now() - startedAt;
    try {
      if (choice.engine === "local") {
        const out = await api.run(bankId, question.id, code, mode, mode === "custom" ? customInput : undefined, durationMs);
        finish(mode, { ...out, engine: "local", engineLabel: `本机 · ${local?.label ?? question.language}` });
      } else {
        let tests;
        if (mode === "custom") {
          tests = [{ index: 0, name: "自定义输入", stdin: customInput, expected: null, hidden: false }];
        } else if (mode === "submit") {
          tests = (await api.codeTests(bankId, question.id)).tests;
        } else {
          tests = question.tests.map((t, index) => ({ index, name: t.name, stdin: t.stdin, expected: t.expected, hidden: false }));
        }
        let out = await runInBrowser(
          {
            language: question.language,
            code,
            harness: question.harness,
            tests,
            timeLimitMs: question.timeLimitMs,
            compare: question.compare,
          },
          setStatus,
        );
        if (mode === "submit" && out.ok) {
          const graded = await api.codeSubmit(
            bankId,
            question.id,
            code,
            out.results.map((r) => ({
              index: r.index,
              actual: r.actual,
              stderr: r.stderr,
              exitCode: r.exitCode,
              timedOut: r.timedOut,
              durationMs: r.durationMs,
            })),
            durationMs,
          );
          out = {
            ...out,
            results: graded.results,
            passed: graded.passed,
            total: graded.total,
            graded: graded.graded,
            progress: graded.progress,
            explanation: graded.explanation,
            solution: graded.solution,
          };
        }
        finish(mode, out);
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setRunning(null);
      setStatus("");
    }
  };

  const results = output?.results ?? [];
  const current = results[selected] ?? null;
  const compileError = output && !output.ok && output.build && !output.build.ok ? output.build.stderr : null;
  const errorLineNo = compileError ? errorLine(compileError, question.language) : null;
  const customResult = results.length === 1 && results[0].expected == null ? results[0] : null;
  const forced = question.engine !== "auto";

  return (
    <div className="code-workspace">
      <div className="editor-card">
        <div className="editor-bar">
          <span className="lang-chip">{question.language}</span>
          <div className="engine-seg" role="group" aria-label="运行环境">
            <button
              type="button"
              className={choice.engine === "browser" ? "on" : ""}
              disabled={!choice.browserAvailable || forced}
              onClick={() => setPref("browser")}
              title={browserInfo ? `${browserInfo.version}。${browserInfo.note}` : "浏览器引擎不支持该语言"}
            >
              浏览器
            </button>
            <button
              type="button"
              className={choice.engine === "local" ? "on" : ""}
              disabled={!choice.localAvailable || forced}
              onClick={() => setPref("local")}
              title={local?.available ? (local.version ?? "已安装") : "本机未安装该语言工具链"}
            >
              本机
            </button>
          </div>
          <span className="engine-note">{choice.reason}</span>
          <div className="spacer" />
          <button type="button" className="btn ghost sm" onClick={() => handleCode(question.starter)} disabled={running !== null}>
            重置代码
          </button>
        </div>
        <CodeEditor
          ref={editor}
          value={code}
          onChange={handleCode}
          language={question.language}
          dark={dark}
          onRun={() => execute("run")}
          onSubmit={() => execute("submit")}
        />
      </div>

      <div className="run-panel">
        <div className="run-bar">
          <button type="button" className="btn" onClick={() => execute("run")} disabled={disabled}>
            ▶ 运行
          </button>
          <button type="button" className="btn primary" onClick={() => execute("submit")} disabled={disabled}>
            ✓ 提交
          </button>
          <span className="run-hint">Ctrl+Enter 运行 · Ctrl+Shift+Enter 提交</span>
          <div className="spacer" />
          {running && <span className="spinner" />}
          {status && <span className="run-status">{status}</span>}
          {output?.ok && (
            <span className="run-summary">
              {output.passed}/{output.total} 通过 · {output.engineLabel}
            </span>
          )}
        </div>
        {error && <div className="alert error">{error}</div>}
        {choice.engine === "none" && (
          <div className="alert error">
            {choice.reason}。安装 {local?.label ?? question.language} 工具链后刷新页面即可。
          </div>
        )}
        {compileError && (
          <div className="compile-error">
            <div className="compile-head">
              <strong>编译错误</strong>
              {errorLineNo && (
                <button type="button" className="btn ghost sm" onClick={() => editor.current?.jumpToLine(errorLineNo)}>
                  跳到第 {errorLineNo} 行
                </button>
              )}
            </div>
            <pre className="io-block stderr">{compileError}</pre>
          </div>
        )}
        {output && !output.ok && output.error && !compileError && <div className="alert error">{output.error}</div>}

        <div className="run-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === "tests"} className={"tab " + (tab === "tests" ? "on" : "")} onClick={() => setTab("tests")}>
            测试用例
          </button>
          <button type="button" role="tab" aria-selected={tab === "custom"} className={"tab " + (tab === "custom" ? "on" : "")} onClick={() => setTab("custom")}>
            自定义输入
          </button>
          {question.harness && (
            <button type="button" role="tab" aria-selected={tab === "harness"} className={"tab " + (tab === "harness" ? "on" : "")} onClick={() => setTab("harness")}>
              驱动代码
            </button>
          )}
        </div>

        {tab === "tests" && (
          <div className="run-body">
            <div className="case-list">
              {results.length > 0 ? (
                results.map((r, i) => (
                  <button key={i} type="button" className={"case " + (i === selected ? "active" : "")} onClick={() => setSelected(i)}>
                    <span className={"case-dot " + (r.pass === true ? "pass" : r.pass === false ? "fail" : "none")} />
                    <span className="case-name">{r.name}</span>
                    {r.hidden && <span className="case-hidden">隐藏</span>}
                    <span className="case-time">{formatDuration(r.durationMs)}</span>
                  </button>
                ))
              ) : (
                <>
                  {question.tests.map((t, i) => (
                    <div key={i} className="case idle">
                      <span className="case-dot none" />
                      <span className="case-name">{t.name}</span>
                    </div>
                  ))}
                  {question.hiddenCount > 0 && (
                    <div className="case idle">
                      <span className="case-dot none" />
                      <span className="case-name">隐藏用例 × {question.hiddenCount}</span>
                    </div>
                  )}
                </>
              )}
            </div>
            <div className="case-view">
              {current ? (
                <CaseDetail result={current} />
              ) : (
                <p className="empty-hint">
                  点「运行」在示例用例上试跑并查看输出；点「提交」在全部用例（含隐藏用例）上判分。
                </p>
              )}
            </div>
          </div>
        )}

        {tab === "custom" && (
          <div className="custom">
            <textarea
              className="custom-input"
              value={customInput}
              onChange={(event) => setCustomInput(event.target.value)}
              placeholder="输入自定义的 stdin 内容，用来调试程序…"
              rows={4}
              spellCheck={false}
            />
            <div className="custom-actions">
              <button type="button" className="btn sm" onClick={() => execute("custom")} disabled={disabled}>
                运行自定义输入
              </button>
              <span className="run-hint">不会影响成绩</span>
            </div>
            {customResult && <CaseDetail result={customResult} />}
          </div>
        )}

        {tab === "harness" && question.harness && (
          <div className="harness">
            <p className="q-note">
              驱动代码由题库提供，只读：它读取标准输入，调用你写的函数并打印结果。
            </p>
            <pre className="code-block">
              <code>{question.harness}</code>
            </pre>
          </div>
        )}
      </div>
    </div>
  );
}
