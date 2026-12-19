# LearnBank · 给 code agent 的题库契约

LearnBank 是一个本地运行的学习应用：**你（code agent）只负责写题库 JSON**，应用负责渲染、判分、运行代码和记录进度，学习者只需要打开浏览器做题。

| 位置 | 作用 |
|---|---|
| `banks/` | 题库目录。一个 JSON 文件 = 一个题库（通常是一本书的一章） |
| `schema/bank.schema.json` | 题库格式（`learnbank/v1`）的权威定义 |
| `banks/samples/` | 三个可直接参考的完整范例（Python / Go / JavaScript） |
| `data/progress.json` | 学习进度（应用写入，你只读） |
| `npm run bank:check` | 自检：结构 + 语义 + 实际运行参考答案 |
| `npm run report` | 学习报告：薄弱知识点、错题、卡住的代码 |

## 工作流

1. 先和学习者确认范围：哪本书、哪一章、想练到什么程度。
2. 生成模板（或直接手写 JSON）：
   ```bash
   node cli/learnbank.mjs new go/ch01 --title "第 1 章 入门" --book "Go 语言圣经" --chapter 1 --language go
   ```
3. 按下面的格式写题库。一章建议 8–15 题，至少覆盖 4 种题型，代码题 2–3 道。
4. 运行 `npm run bank:check`，按提示修到 **0 个错误**（警告尽量清零）。
5. 告诉学习者刷新页面即可（应用每 4 秒自动发现新题库）。

学完之后：如果学习者说「看看我哪里没掌握」，运行 `npm run report`，针对报告里的薄弱标签和错题再出一组巩固题，写到**新文件**（例如 `banks/go/ch01-review.json`），不要覆盖原题库。

## 题库文件

```json
{
  "schema": "learnbank/v1",
  "title": "第 1 章 入门",
  "description": "覆盖变量、零值、defer 和切片基础",
  "source": { "book": "Go 语言圣经", "author": "Alan Donovan", "chapter": 1, "pages": "1-32" },
  "tags": ["go", "入门"],
  "language": "go",
  "estimatedMinutes": 15,
  "questions": [ ... ]
}
```

| 顶层字段 | 必填 | 说明 |
|---|---|---|
| `schema` | 是 | 固定 `"learnbank/v1"` |
| `title` | 是 | 题库标题 |
| `questions` | 是 | 题目数组，至少 1 题 |
| `description` | 建议 | 这份题库覆盖什么 |
| `source` | 建议 | `book` / `author` / `chapter` / `section` / `pages` / `url` / `note`；书架按 `book` 分组，按 `chapter` 排序 |
| `language` | 代码题默认语言 | 必须是 `config/runtimes.json` 里配置的语言（go / python / javascript） |
| `tags`、`estimatedMinutes` | 可选 | 标签、预计用时（分钟） |

文件路径决定题库 id：`banks/go/ch01.json` → id `go/ch01`。路径只用字母、数字、`-`、`_` 和 `/`；以 `.` 或 `_` 开头的文件会被忽略。

每道题的公共字段：

| 字段 | 必填 | 说明 |
|---|---|---|
| `id` | 是 | 题库内唯一，匹配 `^[A-Za-z0-9][A-Za-z0-9_-]*$`，建议 q1、q2… |
| `type` | 是 | 8 种题型之一，见下 |
| `prompt` | 是 | 题干，支持 Markdown 和代码块 |
| `explanation` | 强烈建议 | 解析，答完后展示；缺失会有警告 |
| `hint` | 可选 | 做题时的提示 |
| `difficulty` | 可选 | 1–5 |
| `tags` | 建议 | 知识点标签，用于统计薄弱点（2–4 个，粒度如 `defer`、`切片`） |
| `points` | 可选 | 分值 |

## 8 种题型

### single（单选）

```json
{ "id": "q1", "type": "single", "prompt": "Go 中 `var s string` 的零值是什么？",
  "options": [{ "id": "a", "text": "空字符串" }, { "id": "b", "text": "`nil`" }, { "id": "c", "text": "未定义" }],
  "answer": "a", "explanation": "字符串零值是空字符串；`nil` 只用于指针、切片、map、通道、接口和函数。",
  "difficulty": 1, "tags": ["变量", "零值"] }
```

`options` 也可以写成字符串数组（id 依次为 a、b、c…）。`answer` 是选项 id。

### multiple（多选）

`answer` 是选项 id 数组，至少 2 个。全对且没有错选才算正确；选对一部分算部分正确。

### boolean（判断）

`answer` 是 `true` 或 `false`。

### fill（填空）

在 `prompt` 里用 `{{1}}`、`{{2}}`… 标记空格，`answers` 按顺序给出每个空的判分规则：

```json
{ "id": "q4", "type": "fill", "prompt": "Go 用 {{1}} 关键字声明常量；多个返回值之间用 {{2}} 分隔。",
  "answers": [{ "accept": ["const"] }, { "accept": ["逗号", ",", "，"] }],
  "explanation": "常量用 `const` 声明。" }
```

`accept` 是可接受的写法数组；`ignoreCase: true` 忽略大小写；`regex: true` 时每一项都当作需要完整匹配的正则。

### short（简答）

`rubric` 是评分点：每个评分点给一组关键词（`anyOf`），学习者的回答里出现任意一个就算命中。全部命中算正确，部分命中算部分正确。

```json
{ "id": "q5", "type": "short", "prompt": "简述 `defer` 的作用和执行时机。",
  "rubric": [
    { "anyOf": ["延迟", "推迟"], "label": "提到延迟执行" },
    { "anyOf": ["返回", "结束"], "label": "提到函数返回时执行" },
    { "anyOf": ["后进先出", "逆序", "LIFO"], "label": "提到后进先出" }
  ],
  "sampleAnswer": "`defer` 把调用推迟到外层函数返回前执行，多个 `defer` 按后进先出执行，参数在声明时就求值。",
  "explanation": "三点最常考：延迟执行、后进先出、参数提前求值。" }
```

没有 `rubric` 时必须给 `sampleAnswer`：应用会展示参考答案，让学习者自评。

### predict（读代码）

给一段代码，问输出是什么。`answer` 是期望输出（字符串或字符串数组，数组表示多种可接受写法）。校验器会**实际运行**这段代码并核对 `answer`。

```json
{ "id": "q6", "type": "predict", "prompt": "下面这段代码的输出是什么？",
  "code": "package main\n\nimport \"fmt\"\n\nfunc main() {\n\tx := 1\n\tdefer fmt.Println(\"deferred:\", x)\n\tx = 2\n\tfmt.Println(\"normal:\", x)\n}\n",
  "answer": ["normal: 2\ndeferred: 1\n"], "explanation": "`defer` 的参数在声明时求值，所以是 1。" }
```

### match（配对）

`pairs` 至少 2 项，每项 `left` / `right` 都要唯一（重复无法判分）。学习者把左边和右边连起来。

```json
{ "id": "q7", "type": "match", "prompt": "把类型和特点配对。",
  "pairs": [
    { "left": "数组 `[3]int`", "right": "长度是类型的一部分" },
    { "left": "切片 `[]int`", "right": "长度可变，底层是数组" }
  ],
  "explanation": "数组长度写进类型；切片是对数组的封装。" }
```

### code（编程）

见下一节。

## 代码题怎么写

```json
{ "id": "q8", "type": "code",
  "prompt": "实现函数 `sumSlice(nums []int) int`：返回切片中所有整数的和。\n\n输入格式：第一行是 `n`，接下来 `n` 行每行一个整数。",
  "starter": "package main\n\n// TODO：返回 nums 中所有整数的和\nfunc sumSlice(nums []int) int {\n\treturn 0\n}\n",
  "harness": "package main\n\nimport (\n\t\"bufio\"\n\t\"fmt\"\n\t\"os\"\n\t\"strconv\"\n)\n\nfunc main() {\n\tsc := bufio.NewScanner(os.Stdin)\n\tsc.Scan()\n\tn, _ := strconv.Atoi(sc.Text())\n\tnums := make([]int, 0, n)\n\tfor i := 0; i < n; i++ {\n\t\tsc.Scan()\n\t\tv, _ := strconv.Atoi(sc.Text())\n\t\tnums = append(nums, v)\n\t}\n\tfmt.Println(sumSlice(nums))\n}\n",
  "solution": "package main\n\nfunc sumSlice(nums []int) int {\n\tsum := 0\n\tfor _, v := range nums {\n\t\tsum += v\n\t}\n\treturn sum\n}\n",
  "tests": [
    { "name": "示例 1", "stdin": "3\n1\n2\n3\n", "expected": "6\n" },
    { "name": "空切片", "stdin": "0\n", "expected": "0\n", "hidden": true }
  ],
  "hint": "用 `for _, v := range nums` 遍历并累加。",
  "explanation": "`for range` 同时给出下标和值，这里只需要值。",
  "difficulty": 2, "tags": ["函数", "切片"] }
```

| 字段 | 说明 |
|---|---|
| `starter` | 学习者看到的初始代码。必须能编译 / 运行，只是逻辑没完成（否则校验器会报「没有区分度」） |
| `harness` | 可选的隐藏驱动代码：读取标准输入，调用学习者写的函数并打印结果 |
| `solution` | 参考答案。校验器会实际运行它，必须通过全部用例；学习者通过后可以查看 |
| `tests` | 用例数组：`stdin` → 期望的 `stdout`。至少留一个可见用例，隐藏用例（`hidden: true`）只在提交时运行 |
| `mode` | `write`（默认，编写）或 `fix`（修复 bug） |
| `bugHint` | `mode: "fix"` 时指出 bug 在哪 |
| `timeLimitMs` | 单个用例的时限，100–20000，默认 3000 |
| `compare` | 输出比较：`ignoreCase`、`ignoreOrder`（按行排序后比较）、`floatTolerance`（数值误差） |
| `engine` | `auto`（默认）/ `browser` / `local`，见「代码在哪里运行」 |
| `skipVerify` | `true` 时校验器不运行本题（输出不确定或依赖外部环境时用） |

有 `harness` 时，学习者的代码和 harness 一起编译运行：

| 语言 | 学习者的文件 | 驱动代码 | 学习者需要 |
|---|---|---|---|
| go | `solution.go` | `main.go` | 写 `package main`，**不要**定义 `func main()` |
| python | `solution.py` | `main.py` | 写函数，harness 里 `from solution import *` |
| javascript | `solution.js` | `main.js` | 用 `module.exports` 导出，harness 里 `require('./solution.js')` |

没有 `harness` 时，`starter` 必须是完整的可运行程序（自己读 stdin、打印结果）。

### 代码在哪里运行

学习者可以在代码题上方切换「浏览器 / 本机」；题目的 `engine` 可以固定其中一种。

| 语言 | 浏览器引擎（默认，零安装） | 本机引擎（兜底） | 浏览器引擎的限制 |
|---|---|---|---|
| javascript | Web Worker，Node 风格环境（`console`、`process`、`module.exports`、`require('fs'\|'path'\|'util')`） | Node.js | 没有 npm 包；`fs` 只能读标准输入 |
| typescript | Sucrase 转译后同上 | 未配置 | 只转译，不做类型检查 |
| python | Pyodide（CPython 编译成 WebAssembly） | `python` | 标准库可用，第三方包未预装 |
| go | Yaegi 解释器（WebAssembly） | `go build` 真实编译器 | 只支持标准库，语言特性到 Go 1.22 左右；是解释器不是编译器 |

- `engine: "auto"`（默认）：浏览器引擎优先，本机没装工具链时不影响做题。
- `engine: "local"`：**必须**用本机工具链。框架题（gin、gorm、Spring…）、需要第三方包的题、需要真实编译器行为的题都要用它。
- `engine: "browser"`：强制浏览器引擎（本机没装工具链也能做）。

写代码题时的注意事项：

- 判分只看 stdout 是否等于 `expected`（按 `compare` 规则比较：统一换行符、去掉行尾空格、忽略首尾空行）。不要依赖 stderr 或退出码。
- 浏览器 Go 引擎是解释器：标准库的输入输出（`fmt.Scan`、`bufio.NewScanner(os.Stdin)`、`fmt.Println`）都可用；文件、网络、`os/exec` 不要用。
- 隐藏用例要覆盖边界：空输入、单个元素、负数、重复值、上下界。

## 判分规则

| 题型 | 规则 |
|---|---|
| single / boolean | 严格相等 |
| multiple | 全对且无错选 = 正确；否则按 (命中 − 错选) / 正确选项数 计分，最低 0 |
| fill | 每个空独立判分，全对 = 正确，部分对 = 部分正确 |
| short | 有 `rubric`：按命中的评分点计分；无 `rubric`：学习者对照参考答案自评 |
| predict | 输出与任一可接受答案按 `compare` 比较 |
| match | 每对独立计分 |
| code | 通过用例数 / 总数：全过 = 正确，部分过 = 部分正确，否则 = 错误 |

判分在服务端完成（`shared/grade.mjs`），学习者改不了结果。

## 自检

```bash
npm run bank:check                          # 校验 banks/ 下所有题库（含运行验证）
node cli/learnbank.mjs validate banks/go/ch01.json   # 只校验一个文件
node cli/learnbank.mjs validate --no-run    # 只做结构与语义检查，不运行代码
node cli/learnbank.mjs validate --json      # 机器可读的输出
node cli/learnbank.mjs list                 # 列出题库与进度
```

有错误时退出码为 1。运行验证会做三件事：

1. 用本机工具链实际运行每道代码题的 `solution`，必须通过全部用例。
2. 实际运行 `starter`，它**不能**通过全部用例（否则题目没有区分度）。
3. 实际运行每道 predict 题的 `code`，核对 `answer` 与真实输出一致。

没有安装对应语言工具链时，会跳过相关题目的运行验证并给出 NOTE。

常见错误：

| 报错 | 修法 |
|---|---|
| 占位符与 `answers` 数量不一致 | `prompt` 里的 `{{1}}`、`{{2}}`… 必须和 `answers` 一一对应 |
| `answer` 不在选项 id 中 | 选项 id 是 a、b、c…（或你显式写的 id） |
| 不允许的字段 | 每种题型只能用自己那组字段，见 `shared/question.mjs` 的 `TYPE_FIELDS` |
| 初始代码已经通过全部用例 | 把 `starter` 改成未完成的骨架；`fix` 题的 `starter` 必须真的带 bug |
| 参考答案未通过用例 | 修 `solution`，或修 `tests[].expected` |
| predict 的 `answer` 与实际输出不一致 | 改成实际输出；输出本来就不确定时加 `"skipVerify": true` |

## 质量要求

- 每道题都要有 `explanation`：解释「为什么」，这是学习效果的关键。
- 一章 8–15 题，题型至少 4 种；代码题 2–3 道，其中至少一道 `fix`（调试）。
- 选项要有似是而非的干扰项；不要把答案写进 `prompt` 或 `hint`。
- `starter` 不要故意留语法错误（`fix` 题除外，但 bug 要真实且可定位）。
- `tags` 粒度适中（2–4 个），报告靠它统计薄弱知识点。
- 用自己的话出题：不要逐字照搬教材原文或真实试题。

## 进度与报告

`data/progress.json` 由应用写入，结构：

```json
{
  "questions": {
    "go/ch01::q8": {
      "status": "correct", "attempts": 2, "correctStreak": 1, "score": 1,
      "lastAt": "2026-12-19T05:03:39.890Z",
      "lastCode": "package main\n...",
      "lastRun": { "passed": 4, "total": 4, "failed": [] },
      "revealed": false,
      "history": [{ "at": "...", "status": "correct", "score": 1, "durationMs": 40809 }]
    }
  },
  "drafts": { "go/ch01::q8": { "code": "...", "updatedAt": "..." } },
  "sessions": [{ "bankId": "go/ch01", "mode": "practice", "total": 10, "correct": 8, "partial": 1, "incorrect": 1 }]
}
```

`npm run report`（或 `npm run report -- --bank go/ch01`）输出 Markdown 报告，包含：总览、按题库统计、薄弱知识点（标签正确率低于 80%）、需要关注的题目（错误 / 部分正确 / 看过答案，含学习者的作答、代码和失败用例）、未作答的题目。读完后据此出巩固题。

## 不要做的事

- 不要修改 `web/`、`server/`、`shared/`、`schema/`、`cli/`、`engines/`（除非学习者明确要求改框架本身）。
- 不要手改 `data/progress.json`，也不要删除学习者的进度。
- 不要把密钥、令牌或个人信息写进题库。
- 不要在没跑 `npm run bank:check` 的情况下告诉学习者「题库好了」。
