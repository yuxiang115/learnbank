# LearnBank

对 AI agent 友好的学习框架：**把书或想学的内容交给 code agent（Claude Code、MCode、Cursor…），它把题库写成 JSON，你打开浏览器做题。**

- 8 种题型：单选、多选、判断、填空、简答、读代码、配对、编程。
- 代码题像 LeetCode 一样直接写、直接运行、看失败用例；基础语言（JavaScript / TypeScript / Python / Go）**不用装任何东西**，在浏览器里就能跑。
- 进度和错题自动记录，随时可以生成学习报告，让 agent 针对你的薄弱点再出题。
- 题库就是 `banks/` 里的 JSON 文件，agent 写完自检，页面自动出现。

## 快速开始

需要 Node.js 18+（开发时用的是 22）。

```bash
npm install
npm start
```

然后打开 <http://127.0.0.1:4321>。`npm start` 会把 Pyodide 同步到本地、按需构建前端、启动服务。

浏览器里的 Go 引擎（`web/public/go/yaegi.wasm`，约 39 MB）不随仓库提交，需要本机装有 Go 后构建一次：

```bash
npm run engine:go
```

不构建也能用：Go 题的浏览器引擎会报错（找不到引擎文件），在题目上方切到「本机」引擎即可（同样需要本机装有 Go）。

书架上已经带了三个示例题库（Python 自检、Go 入门、JavaScript 自检），可以直接做题感受一下。

## 怎么用

1. 打开你的 code agent，告诉它：「我在用 LearnBank 学习。这是《Go 语言圣经》第 1 章，请帮我出一套题（各种题型都要有，代码题要能直接运行），写进 `banks/go-bible/ch01.json`，然后运行 `npm run bank:check` 确认无误。」
2. 它写完题库并自检通过后，回到页面刷新，书架上就出现了。
3. 做题。代码题点「运行」在示例用例上试跑，点「提交」在全部用例（含隐藏用例）上判分；编译错误可以直接跳到对应行。
4. 学完后让 agent 运行 `npm run report`，或者在页面「学习报告」里复制报告发给它，让它针对错题再出一组题。

## 代码在哪里运行

| 语言 | 浏览器引擎（默认） | 本机引擎（兜底） | 浏览器引擎的限制 |
|---|---|---|---|
| JavaScript | Web Worker + Node 风格环境 | Node.js | 没有 npm 包 |
| TypeScript | Sucrase 转译 | — | 只转译，不做类型检查 |
| Python | Pyodide（CPython WASM） | `python` | 标准库可用，第三方包未预装 |
| Go | Yaegi 解释器（WASM） | `go build` 真实编译器 | 只支持标准库，语言特性到 Go 1.22 左右；不是真实编译器 |

- 代码题上方可以切换「浏览器 / 本机」；题库也可以用 `"engine": "local"` 固定用本机工具链（框架题、需要第三方包的题）。
- 浏览器运行库都在本地，不走 CDN：Pyodide（约 14 MB）由 `npm start` 从 `node_modules` 同步到 `web/public/pyodide/`；Go 引擎（约 39 MB）由 `npm run engine:go` 构建到 `web/public/go/`。两者都不随仓库提交。
- 判分始终在服务端完成，浏览器里跑出来的结果也会交给服务端重新核对。

## 页面功能

- **书架**：按书和章节分组，显示进度和正确率；题库文件有错误时会显示具体字段。
- **题库页**：全部 / 未做 / 错题 / 已掌握 筛选，开始练习、只做未做的、只练错题、随机练习、重置进度。
- **做题器**：题目导航点、提示、即时反馈开关、看重答案、重做、上一题 / 下一题；快捷键 `Ctrl+Enter` 提交、`Alt+←/→` 切换题目（代码编辑器里 `Ctrl+Enter` 运行、`Ctrl+Shift+Enter` 提交）。
- **代码工作区**：语法高亮编辑器、运行 / 提交、自定义输入、查看驱动代码、逐行对比期望与实际输出、编译错误跳行。
- **错题本**：做错、部分正确、看过答案的题都会收进来，重新做对一次就移出。
- **学习报告**：与 `npm run report` 相同，可一键复制给 agent。
- 深色 / 浅色主题。

## 目录结构

```text
banks/            题库（code agent 写）           banks/samples/ 是三个范例
data/             学习进度 progress.json（应用写，agent 只读）
schema/           题库格式 bank.schema.json
shared/           题目模型、判分、校验、报告（服务端与 CLI 共用）
server/           HTTP API、本机代码执行、题库与进度存储
cli/              给 agent 的命令行：validate / new / list / report
web/              前端（React + Vite）
  src/runtime/   浏览器引擎：JS/TS worker、Pyodide、Yaegi
  public/        浏览器运行库（pyodide/、go/；本地生成，不入库）
engines/go/      Go 浏览器引擎的源码（Yaegi 编译成 WASM）
config/          本机运行时配置 runtimes.json
scripts/         启动、同步运行库、构建 Go 引擎
```

## 常用命令

| 命令 | 作用 |
|---|---|
| `npm start` | 同步运行库、按需构建前端、启动服务（默认 <http://127.0.0.1:4321>） |
| `npm run dev` | 开发模式：API 服务 + Vite 热更新（<http://localhost:5173>） |
| `npm run build` | 构建前端到 `web/dist/` |
| `npm run typecheck` | TypeScript 类型检查 |
| `npm run bank:check` | 校验题库（结构 + 语义 + 实际运行参考答案） |
| `npm run report` | 输出学习报告（Markdown） |
| `npm run engine:go` | 构建浏览器 Go 引擎（首次克隆后需要；改了 `engines/go/` 之后重跑；需要本机装有 Go） |
| `node cli/learnbank.mjs new <id> …` | 生成题库模板 |

## 常见问题

- **端口被占用**：换端口启动，PowerShell 里 `$env:PORT=4322; npm start`。
- **题库没出现**：看页面上「题库校验失败」的提示，或运行 `npm run bank:check`；应用每 4 秒检查一次 `banks/`，正常情况下不用重启。
- **Python 需要第三方包 / Go 框架题**：这类题让 agent 在题目里写 `"engine": "local"`，并在本机装好对应工具链。
- **Go 题报「浏览器引擎出错」**：没跑过 `npm run engine:go`（或没装 Go）。装好 Go 后运行一次即可；也可以先切到「本机」引擎做题。
- **浏览器 Go 引擎和本机编译结果不一致**：浏览器里是 Yaegi 解释器，只支持标准库；需要真实编译器行为时切到「本机」。
- **想清空进度**：题库页的「重置进度」，或删除 `data/progress.json`。
- **想改题库格式或题型**：看 `AGENTS.md`（写题库的完整契约）和 `schema/bank.schema.json`。

## 设计说明

```text
┌──────────────────────────── 浏览器 ────────────────────────────┐
│  书架 · 题库 · 做题器 · 错题本 · 报告                            │
│  代码题在 Web Worker 里跑：JS/TS、Pyodide(Python)、Yaegi(Go)     │
└───────────────┬───────────────────────────────────────────────┘
                │  HTTP（127.0.0.1:4321）
┌───────────────▼─────────────── Node 服务 ─────────────────────┐
│  题库加载与校验 · 判分 · 本机代码执行（go build / python / node） │
│  进度存储（原子写入）                                           │
└───────────────┬─────────────────────────────┬─────────────────┘
        banks/*.json                 data/progress.json
      （code agent 写）               （应用写，agent 读）
```

- **题库是数据，不是代码**：agent 只需要写 JSON，不需要碰前端；格式由 JSON Schema 和语义校验器约束，错误信息直接告诉它怎么改。
- **判分在服务端**：学习者拿到的题目是脱敏的（没有答案、没有隐藏用例），浏览器跑出来的代码结果也会交给服务端重新核对。
- **两种引擎**：浏览器引擎保证零安装就能做题；本机引擎用真实工具链兜底，覆盖框架和第三方库。
- **进度是 agent 可读的**：一个 JSON 文件 + 一份 Markdown 报告，agent 据此出下一组题。
