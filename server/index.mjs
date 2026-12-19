// LearnBank server: REST API (banks, grading, code runs, progress) + static frontend.
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { dirname, extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { BankStore } from "./banks.mjs";
import { ProgressStore, ensureEntry, entrySummary, recordAttempt, summarizeRun } from "./progress.mjs";
import { Runner, loadRuntimes } from "./runner.mjs";
import { compareOutput, grade } from "../shared/grade.mjs";
import { sanitizeQuestion } from "../shared/question.mjs";
import { buildReport, getEntry, qkey, summarize } from "../shared/report.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.PORT || 4321);
const HOST = process.env.HOST || "127.0.0.1";

const runtimes = loadRuntimes(ROOT);
const banksStore = new BankStore({ dir: join(ROOT, "banks"), languages: Object.keys(runtimes) });
const progressStore = new ProgressStore(join(ROOT, "data", "progress.json"));
const runner = new Runner(runtimes);

function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(body);
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 2 * 1024 * 1024) throw httpError(413, "请求体过大");
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString("utf8");
  return text ? JSON.parse(text) : {};
}

function bankSummary(bank, progress) {
  const types = {};
  for (const q of bank.questions) types[q.type] = (types[q.type] ?? 0) + 1;
  return {
    id: bank.id,
    title: bank.title,
    description: bank.description,
    source: bank.source,
    tags: bank.tags,
    language: bank.language,
    estimatedMinutes: bank.estimatedMinutes,
    counts: summarize(bank, progress),
    types,
    warnings: bank.warnings.length,
  };
}

async function getHome() {
  const [{ banks, errors }, progress, runtimeList] = await Promise.all([
    banksStore.list(),
    progressStore.load(),
    runner.detectAll(),
  ]);
  const summaries = banks.map((b) => bankSummary(b, progress));
  const groups = new Map();
  const ungrouped = [];
  for (const s of summaries) {
    const book = s.source?.book;
    if (!book) {
      ungrouped.push(s);
      continue;
    }
    if (!groups.has(book)) groups.set(book, { title: book, author: s.source.author ?? null, banks: [] });
    groups.get(book).banks.push(s);
  }
  const byChapter = (a, b) =>
    String(a.source?.chapter ?? "").localeCompare(String(b.source?.chapter ?? ""), undefined, { numeric: true }) ||
    a.id.localeCompare(b.id);
  const books = [...groups.values()].map((g) => ({ ...g, banks: g.banks.sort(byChapter) }));
  books.sort((a, b) => a.title.localeCompare(b.title, "zh-CN"));
  const stats = { total: 0, answered: 0, correct: 0, partial: 0, incorrect: 0, unanswered: 0 };
  for (const s of summaries) {
    for (const k of Object.keys(stats)) stats[k] += s.counts[k];
  }
  stats.accuracy = stats.answered ? stats.correct / stats.answered : null;
  stats.review = stats.partial + stats.incorrect;
  return { revision: banksStore.revision, stats, books, ungrouped, errors, runtimes: runtimeList };
}

async function getBank(id) {
  const { banks, errors } = await banksStore.list();
  const bank = banks.find((b) => b.id === id);
  if (!bank) {
    const broken = errors.find((e) => e.id === id);
    throw httpError(
      404,
      broken
        ? `题库 ${id} 校验失败：${broken.errors[0].path}: ${broken.errors[0].message}`
        : `题库不存在：${id}`,
    );
  }
  const progress = await progressStore.load();
  const questions = bank.questions.map((q) => ({
    ...sanitizeQuestion(q),
    progress: entrySummary(getEntry(progress, bank.id, q.id)),
    draft: progress.drafts?.[qkey(bank.id, q.id)] ?? null,
  }));
  return {
    bank: {
      id: bank.id,
      title: bank.title,
      description: bank.description,
      source: bank.source,
      tags: bank.tags,
      language: bank.language,
      estimatedMinutes: bank.estimatedMinutes,
      warnings: bank.warnings,
    },
    questions,
  };
}

async function getReview() {
  const { banks } = await banksStore.list();
  const progress = await progressStore.load();
  const items = [];
  for (const bank of banks) {
    for (const q of bank.questions) {
      const entry = getEntry(progress, bank.id, q.id);
      if (!entry) continue;
      const needs =
        entry.status === "incorrect" ||
        entry.status === "partial" ||
        (entry.revealed && entry.status !== "correct");
      if (!needs) continue;
      items.push({
        bankId: bank.id,
        bankTitle: bank.title,
        question: sanitizeQuestion(q),
        progress: entrySummary(entry),
        lastAt: entry.lastAt ?? null,
      });
    }
  }
  items.sort((a, b) => String(b.lastAt ?? "").localeCompare(String(a.lastAt ?? "")));
  return { items };
}

async function findQuestion(bankId, questionId) {
  const bank = await banksStore.get(bankId);
  if (!bank) throw httpError(404, `题库不存在或校验失败：${bankId}`);
  const q = bank.questions.find((x) => x.id === questionId);
  if (!q) throw httpError(404, `题目不存在：${bankId}/${questionId}`);
  return { bank, q };
}

async function gradeCodeRun({ bankId, q, code, out, durationMs }) {
  const status = out.passed === out.total ? "correct" : out.passed > 0 ? "partial" : "incorrect";
  const score = out.total ? out.passed / out.total : 0;
  const entry = await progressStore.update((p) =>
    recordAttempt(p, bankId, q.id, { status, score, code, run: summarizeRun(out), durationMs }),
  );
  return {
    graded: { status, score },
    progress: entrySummary(entry),
    explanation: status === "correct" ? (q.explanation ?? "") : undefined,
    solution: status === "correct" ? (q.solution ?? null) : undefined,
  };
}

async function handleApi(req, res, url) {
  const path = url.pathname;
  const method = req.method ?? "GET";

  if (method === "GET" && path === "/api/health") return sendJson(res, 200, { ok: true, version: "0.1.0" });
  if (method === "GET" && path === "/api/home") return sendJson(res, 200, await getHome());
  if (method === "GET" && path === "/api/revision") {
    await banksStore.list();
    return sendJson(res, 200, { revision: banksStore.revision });
  }
  if (method === "GET" && path === "/api/bank") return sendJson(res, 200, await getBank(url.searchParams.get("id") ?? ""));
  if (method === "GET" && path === "/api/review") return sendJson(res, 200, await getReview());
  if (method === "GET" && path === "/api/report") {
    const { banks } = await banksStore.list();
    const progress = await progressStore.load();
    const text = buildReport({ banks, progress, bankId: url.searchParams.get("bank") });
    res.writeHead(200, { "content-type": "text/markdown; charset=utf-8", "cache-control": "no-store" });
    return res.end(text);
  }

  if (method === "POST" && path === "/api/answer") {
    const { bankId, questionId, answer = {}, durationMs } = await readJson(req);
    const { q } = await findQuestion(bankId, questionId);
    if (q.type === "code") throw httpError(400, "编程题请通过 /api/run 或 /api/code-submit 提交");
    let g;
    if (q.type === "short" && !q.rubric && (answer.selfGrade === "correct" || answer.selfGrade === "incorrect")) {
      const ok = answer.selfGrade === "correct";
      g = {
        status: ok ? "correct" : "incorrect",
        score: ok ? 1 : 0,
        detail: { needsSelfGrade: true, items: [] },
        correctAnswer: { sampleAnswer: q.sampleAnswer ?? "", rubric: [] },
      };
    } else {
      g = grade(q, answer);
    }
    const entry = await progressStore.update((p) =>
      recordAttempt(p, bankId, questionId, { status: g.status, score: g.score, answer, durationMs }),
    );
    return sendJson(res, 200, { ...g, explanation: q.explanation ?? "", progress: entrySummary(entry) });
  }

  if (method === "POST" && path === "/api/run") {
    const { bankId, questionId, code = "", mode = "run", stdin, durationMs } = await readJson(req);
    const { q } = await findQuestion(bankId, questionId);
    if (q.type !== "code") throw httpError(400, "只有编程题可以运行代码");
    const tests =
      mode === "custom"
        ? [{ name: "自定义输入", stdin: stdin ?? "", expected: null }]
        : mode === "submit"
          ? q.tests
          : q.tests.filter((t) => !t.hidden);
    const out = await runner.run({
      language: q.language,
      code,
      harness: q.harness,
      tests,
      timeLimitMs: q.timeLimitMs,
      compare: q.compare,
    });
    const graded = mode === "submit" && out.ok ? await gradeCodeRun({ bankId, q, code, out, durationMs }) : {};
    return sendJson(res, 200, { ...out, ...graded });
  }

  // All test cases (including hidden ones), for engines that run code on the client (browser WebAssembly).
  if (method === "POST" && path === "/api/code-tests") {
    const { bankId, questionId } = await readJson(req);
    const { q } = await findQuestion(bankId, questionId);
    if (q.type !== "code") throw httpError(400, "只有编程题有测试用例");
    return sendJson(res, 200, {
      language: q.language,
      harness: q.harness ?? null,
      timeLimitMs: q.timeLimitMs,
      compare: q.compare ?? {},
      tests: q.tests.map((t, index) => ({ index, name: t.name, stdin: t.stdin, expected: t.expected, hidden: t.hidden })),
    });
  }

  // Client-side engine results: the server re-grades them against the real expected outputs.
  if (method === "POST" && path === "/api/code-submit") {
    const { bankId, questionId, code = "", outputs = [], durationMs } = await readJson(req);
    const { q } = await findQuestion(bankId, questionId);
    if (q.type !== "code") throw httpError(400, "只有编程题可以提交代码");
    const results = q.tests.map((t, index) => {
      const o = outputs.find((x) => x && x.index === index) ?? {};
      const clean = !o.timedOut && o.exitCode === 0;
      return {
        index,
        name: t.name,
        hidden: t.hidden,
        pass: clean && compareOutput(t.expected, o.actual ?? "", q.compare),
        stdin: t.stdin,
        expected: t.expected,
        actual: o.actual ?? "",
        stderr: o.stderr ?? "",
        exitCode: o.exitCode ?? null,
        timedOut: Boolean(o.timedOut),
        durationMs: o.durationMs ?? null,
      };
    });
    const out = { ok: true, language: q.language, results, passed: results.filter((r) => r.pass).length, total: results.length };
    const graded = await gradeCodeRun({ bankId, q, code, out, durationMs });
    return sendJson(res, 200, { ...out, ...graded });
  }

  if (method === "POST" && path === "/api/reveal") {
    const { bankId, questionId } = await readJson(req);
    const { q } = await findQuestion(bankId, questionId);
    const entry = await progressStore.update((p) => {
      const e = ensureEntry(p, bankId, questionId);
      e.revealed = true;
      return e;
    });
    return sendJson(res, 200, {
      correctAnswer: q.type === "code" ? null : grade(q, {}).correctAnswer,
      explanation: q.explanation ?? "",
      solution: q.solution ?? null,
      progress: entrySummary(entry),
    });
  }

  if (method === "PUT" && path === "/api/draft") {
    const { bankId, questionId, code, answer } = await readJson(req);
    await findQuestion(bankId, questionId);
    await progressStore.update((p) => {
      const key = qkey(bankId, questionId);
      const prev = p.drafts[key] ?? {};
      p.drafts[key] = {
        ...prev,
        ...(code !== undefined ? { code } : {}),
        ...(answer !== undefined ? { answer } : {}),
        updatedAt: new Date().toISOString(),
      };
    });
    return sendJson(res, 200, { ok: true });
  }

  if (method === "POST" && path === "/api/reset") {
    const { bankId, questionId } = await readJson(req);
    await progressStore.update((p) => {
      if (questionId) {
        const key = qkey(bankId, questionId);
        delete p.questions[key];
        delete p.drafts[key];
        return;
      }
      const prefix = `${bankId}::`;
      for (const key of Object.keys(p.questions)) if (key.startsWith(prefix)) delete p.questions[key];
      for (const key of Object.keys(p.drafts)) if (key.startsWith(prefix)) delete p.drafts[key];
    });
    return sendJson(res, 200, { ok: true });
  }

  if (method === "POST" && path === "/api/session") {
    const body = await readJson(req);
    await progressStore.update((p) => {
      p.sessions = [
        ...(p.sessions ?? []),
        {
          id: `s${Date.now()}`,
          bankId: body.bankId ?? null,
          mode: body.mode ?? "practice",
          startedAt: body.startedAt ?? null,
          finishedAt: body.finishedAt ?? new Date().toISOString(),
          total: body.total ?? 0,
          correct: body.correct ?? 0,
          partial: body.partial ?? 0,
          incorrect: body.incorrect ?? 0,
        },
      ].slice(-200);
    });
    return sendJson(res, 200, { ok: true });
  }

  return sendJson(res, 404, { error: `未知接口：${method} ${path}` });
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".wasm": "application/wasm",
  ".zip": "application/zip",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

async function serveStatic(req, res, url) {
  const dist = join(ROOT, "web", "dist");
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    res.writeHead(400);
    return res.end("Bad request");
  }
  if (pathname.endsWith("/")) pathname += "index.html";
  const file = normalize(join(dist, pathname));
  if (file !== dist && !file.startsWith(dist + sep)) {
    res.writeHead(403);
    return res.end("Forbidden");
  }
  try {
    const st = await stat(file);
    if (!st.isFile()) throw new Error("not a file");
    const data = await readFile(file);
    const type = MIME[extname(file).toLowerCase()] ?? "application/octet-stream";
    const cache = file.endsWith("index.html") ? "no-cache" : "public, max-age=3600";
    res.writeHead(200, { "content-type": type, "cache-control": cache });
    return res.end(data);
  } catch {
    try {
      const data = await readFile(join(dist, "index.html"));
      res.writeHead(200, { "content-type": MIME[".html"], "cache-control": "no-cache" });
      return res.end(data);
    } catch {
      res.writeHead(503, { "content-type": "text/plain; charset=utf-8" });
      return res.end("前端尚未构建，请先运行 npm run build");
    }
  }
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
    if (url.pathname.startsWith("/api/")) return await handleApi(req, res, url);
    return await serveStatic(req, res, url);
  } catch (e) {
    const status = e.status ?? 500;
    if (status >= 500) console.error("[learnbank]", e);
    return sendJson(res, status, { error: String(e.message ?? e) });
  }
});

server.on("error", (e) => {
  if (e.code === "EADDRINUSE") {
    console.error(`[learnbank] 端口 ${PORT} 已被占用。换一个端口：PORT=4322 npm start`);
  } else {
    console.error("[learnbank] 启动失败：", e.message);
  }
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log(`[learnbank] 已启动： http://${HOST === "0.0.0.0" ? "localhost" : HOST}:${PORT}`);
  console.log("[learnbank] 题库目录：banks/   进度文件：data/progress.json");
});
