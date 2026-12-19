import type { EngineKind, EnginePref, LocalRuntime } from "../types";

export interface BrowserEngineInfo {
  id: string;
  label: string;
  version: string;
  note: string;
}

/** Languages that run in the browser (WebAssembly / native), with no installation. */
export const BROWSER_ENGINES: Record<string, BrowserEngineInfo> = {
  javascript: { id: "javascript", label: "JavaScript", version: "浏览器内置", note: "" },
  typescript: { id: "typescript", label: "TypeScript", version: "Sucrase 转译", note: "只转译，不做类型检查" },
  python: { id: "python", label: "Python", version: "Pyodide（CPython）", note: "标准库可用，第三方包未预装" },
  go: {
    id: "go",
    label: "Go",
    version: "Yaegi 解释器",
    note: "标准库，语言特性到 Go 1.22 左右；是解释器而非真实编译器，框架题请用本机引擎",
  },
};

export interface EngineChoice {
  engine: EngineKind;
  browserAvailable: boolean;
  localAvailable: boolean;
  /** Why this engine was picked (shown next to the selector). */
  reason: string;
}

export function chooseEngine(language: string, wanted: EnginePref, runtimes: LocalRuntime[]): EngineChoice {
  const browserAvailable = language in BROWSER_ENGINES;
  const local = runtimes.find((r) => r.id === language);
  const localAvailable = Boolean(local?.available);
  const base = { browserAvailable, localAvailable };

  if (wanted === "local") {
    if (localAvailable) return { ...base, engine: "local", reason: "按题目或你的设置使用本机工具链" };
    if (browserAvailable) return { ...base, engine: "browser", reason: `本机没有安装 ${local?.label ?? language}，改用浏览器引擎` };
    return { ...base, engine: "none", reason: `本机没有安装 ${local?.label ?? language}` };
  }
  if (browserAvailable) {
    const info = BROWSER_ENGINES[language];
    return { ...base, engine: "browser", reason: wanted === "auto" ? `浏览器引擎优先：${info.version}` : "按你的设置使用浏览器引擎" };
  }
  if (localAvailable) return { ...base, engine: "local", reason: "浏览器引擎不支持该语言，使用本机工具链" };
  return { ...base, engine: "none", reason: `没有可用的 ${local?.label ?? language} 运行环境` };
}
