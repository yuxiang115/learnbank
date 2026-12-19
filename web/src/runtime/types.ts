import type { CompareOptions } from "../types";

/** One run request for a browser engine. Tests with expected === null just show the output. */
export interface EngineRunRequest {
  language: string;
  code: string;
  harness: string | null;
  tests: { index: number; name: string; stdin: string; expected: string | null; hidden: boolean }[];
  timeLimitMs: number;
  compare: CompareOptions;
}

export interface LangRequest {
  code: string;
  harness: string | null;
  stdin: string;
}

export interface RawResult {
  stdout: string;
  stderr: string;
  exitCode: number | null;
  errorKind?: "compile" | "runtime" | "engine";
  error?: string;
  durationMs?: number;
}

export type EngineStatus = (message: string) => void;

export interface WorkerRequest extends LangRequest {
  id: number;
  kind: "run";
  language: string;
}

export type WorkerResponse =
  | { id: number; kind: "status"; message: string }
  | ({ id: number; kind: "result" } & RawResult);
