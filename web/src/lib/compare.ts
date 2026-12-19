import type { CompareOptions } from "../types";

/** Normalize program output: CRLF → LF, drop trailing spaces, trim blank edges. Mirrors shared/grade.mjs. */
export function normalizeOutput(text: string, { ignoreCase = false }: CompareOptions = {}): string {
  let t = String(text ?? "").replace(/\r\n?/g, "\n");
  if (ignoreCase) t = t.toLowerCase();
  t = t
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/g, ""))
    .join("\n");
  return t.replace(/^\n+/, "").replace(/\n+$/, "");
}

const isNumber = (token: string) => token !== "" && Number.isFinite(Number(token));

/** Compare expected vs actual program output. Mirrors shared/grade.mjs (the server re-grades submissions). */
export function compareOutput(expected: string, actual: string, compare: CompareOptions = {}): boolean {
  let e = normalizeOutput(expected, compare);
  let a = normalizeOutput(actual, compare);
  if (compare.ignoreOrder) {
    const sortLines = (s: string) => s.split("\n").sort().join("\n");
    e = sortLines(e);
    a = sortLines(a);
  }
  if (e === a) return true;
  if (compare.floatTolerance != null) {
    const te = e.split(/\s+/);
    const ta = a.split(/\s+/);
    if (te.length === ta.length && te.length > 0 && te.every(isNumber) && ta.every(isNumber)) {
      return te.every((token, i) => Math.abs(Number(token) - Number(ta[i])) <= compare.floatTolerance!);
    }
  }
  return false;
}
