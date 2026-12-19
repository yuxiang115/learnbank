# CLAUDE.md

本仓库是 LearnBank（本地学习应用）。写题库之前请先读 [AGENTS.md](AGENTS.md)：题库 JSON 的格式、8 种题型、代码题的引擎限制、判分规则和自检命令都在那里。

最常用的三条命令：

- `npm run bank:check` — 写完题库必须运行，修到 0 个错误再告诉学习者
- `npm run report` — 查看学习者的薄弱知识点和错题，据此出巩固题
- `node cli/learnbank.mjs new <bankId> --book <书名> --chapter <章节> --language go` — 生成题库模板

范例题库在 `banks/samples/`（Python、Go、JavaScript 各一份）。

不要修改 `web/`、`server/`、`shared/`、`schema/`、`cli/`、`engines/`，也不要手改 `data/progress.json`。
