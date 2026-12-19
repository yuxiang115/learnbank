import type {
  BankData,
  CodeTests,
  GradeResult,
  HomeData,
  Progress,
  RevealResult,
  ReviewItem,
  RunOutput,
} from "./types";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init);
  const text = await res.text();
  if (!res.ok) {
    let message = `请求失败（HTTP ${res.status}）`;
    try {
      const body = JSON.parse(text);
      if (body?.error) message = body.error;
    } catch {
      /* keep the default message */
    }
    throw new Error(message);
  }
  return (text ? JSON.parse(text) : null) as T;
}

const send = (method: string, data: unknown): RequestInit => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(data),
});

export type ServerRunOutput = Omit<RunOutput, "engine" | "engineLabel">;

export const api = {
  home: () => request<HomeData>("/api/home"),
  revision: () => request<{ revision: string }>("/api/revision"),
  bank: (id: string) => request<BankData>(`/api/bank?id=${encodeURIComponent(id)}`),
  review: () => request<{ items: ReviewItem[] }>("/api/review"),
  report: async (bankId?: string): Promise<string> => {
    const res = await fetch(`/api/report${bankId ? `?bank=${encodeURIComponent(bankId)}` : ""}`);
    if (!res.ok) throw new Error(`获取报告失败（HTTP ${res.status}）`);
    return res.text();
  },
  answer: (bankId: string, questionId: string, answer: unknown, durationMs?: number) =>
    request<GradeResult>("/api/answer", send("POST", { bankId, questionId, answer, durationMs })),
  run: (bankId: string, questionId: string, code: string, mode: "run" | "submit" | "custom", stdin?: string, durationMs?: number) =>
    request<ServerRunOutput>("/api/run", send("POST", { bankId, questionId, code, mode, stdin, durationMs })),
  codeTests: (bankId: string, questionId: string) =>
    request<CodeTests>("/api/code-tests", send("POST", { bankId, questionId })),
  codeSubmit: (
    bankId: string,
    questionId: string,
    code: string,
    outputs: { index: number; actual: string; stderr: string; exitCode: number | null; timedOut: boolean; durationMs: number | null }[],
    durationMs?: number,
  ) => request<ServerRunOutput>("/api/code-submit", send("POST", { bankId, questionId, code, outputs, durationMs })),
  reveal: (bankId: string, questionId: string) =>
    request<RevealResult>("/api/reveal", send("POST", { bankId, questionId })),
  saveDraft: (bankId: string, questionId: string, draft: { code?: string; answer?: unknown }) =>
    request<{ ok: boolean }>("/api/draft", send("PUT", { bankId, questionId, ...draft })),
  reset: (bankId: string, questionId?: string) =>
    request<{ ok: boolean }>("/api/reset", send("POST", { bankId, questionId })),
  session: (data: Record<string, unknown>) => request<{ ok: boolean }>("/api/session", send("POST", data)),
};

export type { Progress };
