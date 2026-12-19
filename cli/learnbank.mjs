#!/usr/bin/env node
// LearnBank CLI — the interface code agents use to author and verify question banks.
//
//   node cli/learnbank.mjs validate [files…] [--no-run] [--json]
//       Check banks against the schema, the per-type rules, and (by actually running code)
//       that reference solutions pass their tests and starter code does not.
//   node cli/learnbank.mjs new <bankId> [--title T] [--book B] [--chapter N] [--language go]
//       Create banks/<bankId>.json from a minimal working template.
//   node cli/learnbank.mjs list
//       List banks with progress.
//   node cli/learnbank.mjs report [--bank <bankId>]
//       Print the Markdown learning report (weak points, wrong answers, stuck code).
import { access, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { validateBank } from "../shared/validate.mjs";
import { compareOutput } from "../shared/grade.mjs";
import { buildReport } from "../shared/report.mjs";
import { BankStore } from "../server/banks.mjs";
import { ProgressStore } from "../server/progress.mjs";
import { Runner, loadRuntimes } from "../server/runner.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const BANKS_DIR = join(ROOT, "banks");

const USAGE = `LearnBank CLI
  node cli/learnbank.mjs validate [files…] [--no-run] [--json]   校验题库（默认还会实际运行代码验证）
  node cli/learnbank.mjs new <bankId> [--title T] [--book B] [--chapter N] [--language go]
  node cli/learnbank.mjs list                                    列出题库与进度
  node cli/learnbank.mjs report [--bank <bankId>]                输出学习报告（Markdown）`;

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith("--")) {
      positional.push(arg);
      continue;
    }
    const key = arg.slice(2);
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith("--")) {
      flags[key] = next;
      i += 1;
    } else {
      flags[key] = true;
    }
  }
  return { positional, flags };
}

const clip = (text, max) => {
  const s = String(text ?? "");
  return s.length > max ? s.slice(0, max) + "…" : s;
};
const firstLines = (text, max = 400) => clip(String(text ?? "").trim().split(/\r?\n/).slice(0, 6).join(" | "), max);

async function listJsonFiles(dir) {
  let entries = [];
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const files = [];
  for (const entry of entries) {
    if (entry.name.startsWith(".") || entry.name.startsWith("_")) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await listJsonFiles(full)));
    else if (entry.isFile() && /\.json$/i.test(entry.name)) files.push(full);
  }
  return files.sort();
}

async function resolveFiles(paths) {
  const out = [];
  for (const p of paths) {
    const full = resolve(process.cwd(), p);
    try {
      await access(full);
    } catch {
      throw new Error(`找不到文件或目录：${p}`);
    }
    if (full.toLowerCase().endsWith(".json")) out.push(full);
    else out.push(...(await listJsonFiles(full)));
  }
  return out;
}

function bankIdOf(file) {
  const rel = relative(ROOT, file).split(sep).join("/");
  return rel.startsWith("banks/") ? rel.slice("banks/".length).replace(/\.json$/i, "") : basename(file).replace(/\.json$/i, "");
}

function describeFailure(f) {
  if (f.timedOut) return `「${f.name}」超时`;
  if (f.exitCode !== 0) return `「${f.name}」退出码 ${f.exitCode}${f.stderr ? "，stderr: " + firstLines(f.stderr, 200) : ""}`;
  return `「${f.name}」期望 ${JSON.stringify(clip(f.expected, 120))}，实际 ${JSON.stringify(clip(f.actual, 120))}`;
}

async function deepVerify({ raw, runner, errors, notes }) {
  const unavailable = new Set();
  for (const [i, q] of raw.questions.entries()) {
    const ctx = `questions[${i}]`;
    if (q.skipVerify) {
      notes.push(`${ctx} 设置了 skipVerify，跳过运行验证`);
      continue;
    }
    const language = q.language ?? raw.language;
    if (q.type === "code") {
      const det = await runner.detect(language);
      if (!det.available) {
        unavailable.add(det.label);
        continue;
      }
      const tests = q.tests.map((t, k) => ({ name: t.name ?? `用例 ${k + 1}`, stdin: t.stdin, expected: t.expected, hidden: Boolean(t.hidden) }));
      const run = (code) => runner.run({ language, code, harness: q.harness, tests, timeLimitMs: q.timeLimitMs, compare: q.compare });
      if (q.solution) {
        const out = await run(q.solution);
        if (!out.ok) {
          errors.push({
            path: `${ctx}.solution`,
            message: `参考答案无法运行：${out.error}。${firstLines(out.build?.stderr ?? "", 500)}`,
            hint: "修正 solution，或检查 harness / tests",
          });
        } else {
          const failed = out.results.filter((r) => !r.pass);
          if (failed.length) {
            errors.push({
              path: `${ctx}.solution`,
              message: `参考答案未通过 ${failed.length}/${out.total} 个用例：${failed.map(describeFailure).join("；")}`,
              hint: "修正 solution，或修正 tests[].expected",
            });
          }
        }
      }
      const starter = await run(q.starter);
      if (starter.ok && starter.passed === starter.total) {
        errors.push({
          path: `${ctx}.starter`,
          message: "初始代码已经通过全部用例，题目没有区分度",
          hint: q.mode === "fix" ? "fix 题的 starter 必须包含 bug" : "把 starter 改成未完成的骨架",
        });
      }
    } else if (q.type === "predict") {
      const det = await runner.detect(language);
      if (!det.available) {
        unavailable.add(det.label);
        continue;
      }
      const out = await runner.run({
        language,
        code: q.code,
        harness: null,
        tests: [{ name: "run", stdin: "", expected: null }],
        timeLimitMs: q.timeLimitMs,
        compare: q.compare,
      });
      if (!out.ok) {
        errors.push({
          path: `${ctx}.code`,
          message: `predict 的代码无法运行：${out.error}。${firstLines(out.build?.stderr ?? "", 400)}`,
        });
        continue;
      }
      const r = out.results[0];
      if (r.timedOut) {
        notes.push(`${ctx} 的代码运行超时（可能在等待输入），已跳过输出核对`);
        continue;
      }
      const accepted = Array.isArray(q.answer) ? q.answer : [q.answer];
      if (r.exitCode !== 0 || !accepted.some((a) => compareOutput(a, r.actual, q.compare))) {
        errors.push({
          path: `${ctx}.answer`,
          message: `answer 与实际运行输出不一致（实际输出：${JSON.stringify(clip(r.actual, 200))}${r.stderr ? "，stderr：" + firstLines(r.stderr, 200) : ""}）`,
          hint: "把 answer 改成实际输出；如果输出本来就不确定，给题目加上 \"skipVerify\": true",
        });
      }
    }
  }
  for (const label of unavailable) notes.push(`未安装 ${label}：相关编程题 / 读代码题没有做运行验证`);
}

async function cmdValidate(paths, flags) {
  const runtimes = loadRuntimes(ROOT);
  const runner = flags["no-run"] ? null : new Runner(runtimes);
  const files = paths.length ? await resolveFiles(paths) : await listJsonFiles(BANKS_DIR);
  if (files.length === 0) {
    console.log("banks/ 目录下没有题库文件。");
    return 0;
  }
  const results = [];
  for (const file of files) {
    const rel = relative(ROOT, file).split(sep).join("/");
    const bankId = bankIdOf(file);
    let raw;
    try {
      raw = JSON.parse(await readFile(file, "utf8"));
    } catch (e) {
      results.push({ file: rel, errors: [{ path: "(文件)", message: `JSON 解析失败：${e.message}` }], warnings: [], notes: [] });
      continue;
    }
    const { errors, warnings } = validateBank(raw, { bankId, languages: Object.keys(runtimes) });
    const notes = [];
    if (errors.length === 0 && runner) await deepVerify({ raw, runner, errors, notes });
    results.push({ file: rel, errors, warnings, notes });
  }

  if (flags.json) {
    console.log(JSON.stringify({ ok: results.every((r) => r.errors.length === 0), files: results }, null, 2));
  } else {
    for (const r of results) {
      console.log(r.file);
      for (const e of r.errors) {
        console.log(`  ERROR  ${e.path}: ${e.message}`);
        if (e.hint) console.log(`         提示：${e.hint}`);
      }
      for (const w of r.warnings) {
        console.log(`  WARN   ${w.path}: ${w.message}`);
        if (w.hint) console.log(`         提示：${w.hint}`);
      }
      for (const n of r.notes) console.log(`  NOTE   ${n}`);
      if (r.errors.length === 0) {
        const runText = runner ? "（含运行验证）" : "（未做运行验证：--no-run）";
        console.log(`  OK     通过 ${runText}，共 ${r.warnings.length} 个警告`);
      }
    }
    const bad = results.filter((r) => r.errors.length).length;
    const errorCount = results.reduce((n, r) => n + r.errors.length, 0);
    const warnCount = results.reduce((n, r) => n + r.warnings.length, 0);
    console.log(`\n共 ${results.length} 个文件：${bad} 个有错误，${results.length - bad} 个通过（${errorCount} 个错误，${warnCount} 个警告）`);
  }
  return results.some((r) => r.errors.length) ? 1 : 0;
}

const CODE_TEMPLATES = {
  go: {
    starter: "package main\n\n// TODO：返回 a + b\nfunc sum(a, b int) int {\n\treturn 0\n}\n",
    harness:
      "package main\n\nimport (\n\t\"bufio\"\n\t\"fmt\"\n\t\"os\"\n\t\"strconv\"\n)\n\nfunc main() {\n\tsc := bufio.NewScanner(os.Stdin)\n\tsc.Scan()\n\tvar a, b int\n\tfmt.Sscan(sc.Text(), &a, &b)\n\tfmt.Println(sum(a, b))\n\t_ = strconv.Itoa\n}\n",
    solution: "package main\n\nfunc sum(a, b int) int {\n\treturn a + b\n}\n",
  },
  python: {
    starter: "def sum(a, b):\n    # TODO：返回 a + b\n    return 0\n",
    harness: "import sys\nfrom solution import *\n\na, b = map(int, sys.stdin.read().split())\nprint(sum(a, b))\n",
    solution: "def sum(a, b):\n    return a + b\n",
  },
  javascript: {
    starter: "function sum(a, b) {\n  // TODO：返回 a + b\n  return 0;\n}\n\nmodule.exports = { sum };\n",
    harness:
      "const { sum } = require('./solution.js');\nconst [a, b] = require('fs').readFileSync(0, 'utf8').trim().split(/\\s+/).map(Number);\nconsole.log(sum(a, b));\n",
    solution: "function sum(a, b) {\n  return a + b;\n}\n\nmodule.exports = { sum };\n",
  },
};

async function cmdNew(positional, flags) {
  const bankId = positional[0];
  if (!bankId) throw new Error("用法：node cli/learnbank.mjs new <bankId> [--title T] [--book B] [--chapter N] [--language go]");
  if (!/^[A-Za-z0-9][A-Za-z0-9._\-\/]*$/.test(bankId)) {
    throw new Error(`bankId "${bankId}" 不合法：只用字母、数字、-、_ 和 /（例如 go/ch01）`);
  }
  const language = typeof flags.language === "string" ? flags.language : "go";
  const tpl = CODE_TEMPLATES[language];
  if (!tpl) throw new Error(`没有 ${language} 的模板，可选：${Object.keys(CODE_TEMPLATES).join(", ")}；也可以直接手写 JSON`);
  const file = join(BANKS_DIR, `${bankId}.json`);
  try {
    await access(file);
    throw new Error(`文件已存在：${relative(ROOT, file)}`);
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
  const source = {};
  if (flags.book) source.book = String(flags.book);
  if (flags.chapter !== undefined) source.chapter = /^\d+$/.test(String(flags.chapter)) ? Number(flags.chapter) : String(flags.chapter);
  const bank = {
    schema: "learnbank/v1",
    title: flags.title ? String(flags.title) : `示例题库（${bankId}）`,
    description: "这是一个模板：按 schema/bank.schema.json 修改或整体替换 questions。",
    ...(Object.keys(source).length ? { source } : {}),
    language,
    questions: [
      {
        id: "q1",
        type: "single",
        prompt: "示例单选题：Go 中 `var x int` 的零值是什么？",
        options: [
          { id: "a", text: "0" },
          { id: "b", text: "nil" },
          { id: "c", text: "未定义" },
        ],
        answer: "a",
        explanation: "Go 的数值类型零值是 0。",
        difficulty: 1,
        tags: ["示例"],
      },
      {
        id: "q2",
        type: "code",
        prompt: "示例编程题：实现 `sum(a, b)`，返回两数之和。",
        starter: tpl.starter,
        harness: tpl.harness,
        solution: tpl.solution,
        tests: [
          { name: "示例 1", stdin: "1 2\n", expected: "3\n" },
          { name: "隐藏用例", stdin: "-5 5\n", expected: "0\n", hidden: true },
        ],
        difficulty: 1,
        tags: ["示例"],
      },
    ],
  };
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, `${JSON.stringify(bank, null, 2)}\n`, "utf8");
  console.log(`已创建 ${relative(ROOT, file).split(sep).join("/")}`);
  console.log("下一步：编辑该文件，然后运行 npm run bank:check 校验。");
  return 0;
}

async function loadAll() {
  const runtimes = loadRuntimes(ROOT);
  const store = new BankStore({ dir: BANKS_DIR, languages: Object.keys(runtimes) });
  const { banks, errors } = await store.list();
  const progress = await new ProgressStore(join(ROOT, "data", "progress.json")).load();
  return { banks, errors, progress };
}

async function cmdList() {
  const { banks, errors, progress } = await loadAll();
  if (banks.length === 0 && errors.length === 0) {
    console.log("还没有题库。");
    return 0;
  }
  const pct = (v) => (v == null ? "—" : `${Math.round(v * 100)}%`);
  for (const bank of banks) {
    const c = (await import("../shared/report.mjs")).summarize(bank, progress);
    const book = bank.source?.book ? ` [${bank.source.book}${bank.source.chapter !== undefined ? " · " + bank.source.chapter : ""}]` : "";
    console.log(`${bank.id.padEnd(28)} ${String(c.total).padStart(3)} 题  已做 ${String(c.answered).padStart(3)}  正确率 ${pct(c.accuracy).padStart(4)}  ${bank.title}${book}`);
  }
  for (const e of errors) console.log(`${e.id.padEnd(28)} 校验失败：${e.errors[0].path}: ${e.errors[0].message}`);
  return errors.length ? 1 : 0;
}

async function cmdReport(flags) {
  const { banks, progress } = await loadAll();
  const bankId = typeof flags.bank === "string" ? flags.bank : null;
  console.log(buildReport({ banks, progress, bankId }));
  return 0;
}

async function main() {
  const { positional, flags } = parseArgs(process.argv.slice(2));
  const cmd = positional.shift();
  switch (cmd) {
    case "validate":
    case "check":
      return await cmdValidate(positional, flags);
    case "new":
      return await cmdNew(positional, flags);
    case "list":
      return await cmdList();
    case "report":
      return await cmdReport(flags);
    case undefined:
    case "help":
    case "--help":
      console.log(USAGE);
      return 0;
    default:
      console.error(`未知命令：${cmd}\n\n${USAGE}`);
      return 2;
  }
}

main()
  .then((code) => process.exit(code))
  .catch((e) => {
    console.error(`错误：${e.message}`);
    process.exit(1);
  });
