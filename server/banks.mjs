// Loads question banks from banks/ on every request (cheap, and picks up edits made by a code agent).
import { readdir, readFile, stat } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { validateBank } from "../shared/validate.mjs";
import { normalizeQuestion } from "../shared/question.mjs";

function hash(text) {
  let h = 5381;
  for (let i = 0; i < text.length; i += 1) h = ((h << 5) + h + text.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

export class BankStore {
  constructor({ dir, languages = [] }) {
    this.dir = dir;
    this.languages = languages;
    this.cache = new Map();
    this.revision = "0";
  }

  async #walk(dir) {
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
      if (entry.isDirectory()) files.push(...(await this.#walk(full)));
      else if (entry.isFile() && /\.json$/i.test(entry.name)) files.push(full);
    }
    return files;
  }

  /** @returns {Promise<{banks: object[], errors: object[]}>} */
  async list() {
    const files = await this.#walk(this.dir);
    const banks = [];
    const errors = [];
    const sigParts = [];
    for (const file of files.sort()) {
      const rel = relative(this.dir, file).split(sep).join("/");
      const id = rel.replace(/\.json$/i, "");
      let st;
      try {
        st = await stat(file);
      } catch {
        continue;
      }
      const sig = `${st.mtimeMs}:${st.size}`;
      sigParts.push(`${id}@${sig}`);
      const cached = this.cache.get(id);
      if (cached && cached.sig === sig) {
        if (cached.bank) banks.push(cached.bank);
        else errors.push(cached.error);
        continue;
      }
      let bank = null;
      let error = null;
      try {
        const raw = JSON.parse(await readFile(file, "utf8"));
        const result = validateBank(raw, { bankId: id, languages: this.languages });
        if (result.errors.length) {
          error = { id, file: `banks/${rel}`, errors: result.errors, warnings: result.warnings };
        } else {
          bank = {
            id,
            title: raw.title,
            description: raw.description ?? "",
            source: raw.source ?? {},
            tags: raw.tags ?? [],
            language: raw.language ?? null,
            estimatedMinutes: raw.estimatedMinutes ?? null,
            warnings: result.warnings,
            questions: raw.questions.map((q) => normalizeQuestion(q, raw)),
          };
        }
      } catch (e) {
        error = {
          id,
          file: `banks/${rel}`,
          errors: [{ path: "(文件)", message: e instanceof SyntaxError ? `JSON 解析失败：${e.message}` : String(e.message) }],
          warnings: [],
        };
      }
      this.cache.set(id, { sig, bank, error });
      if (bank) banks.push(bank);
      else errors.push(error);
    }
    this.revision = hash(sigParts.join("|"));
    return { banks, errors };
  }

  async get(id) {
    const { banks } = await this.list();
    return banks.find((b) => b.id === id) ?? null;
  }
}
