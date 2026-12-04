// 関数ごとの「この変更は何をしているか」を Claude に要約させ、差分の内容と言語ごとにキャッシュする。
// キャッシュは対象リポジトリの .git/review-tools/ に置く（コミットされない）。

import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { Lang } from "../shared/i18n";
import type { FunctionChange } from "../shared/types";
import { claudeOnce, type ClaudeOptions } from "./claude";
import { clipLines, ELLIPSIS, INTERPRET } from "./prompts";

/** Claude を呼ぶ関数（テストでは偽物に差し替える） */
export type ClaudeRunner = (prompt: string, opts: ClaudeOptions) => Promise<string>;

const MODEL = "haiku";
const MAX_DIFF_LINES = 300;
const MAX_TEXT_CHARS = 1500;
const MAX_INTENTS = 3;

interface CacheEntry {
  text: string;
  createdAt: string;
}

/** 1 つの変更についての、言語ごとの解釈 */
type CacheSlot = Partial<Record<Lang, CacheEntry>>;

/** 英語対応より前のファイルは解釈を直下に持っていた（すべて日本語） */
const isLegacyEntry = (v: unknown): v is CacheEntry => !!v && typeof (v as CacheEntry).text === "string";

/** 読み込んだキャッシュを今の形にそろえる */
export function normalizeCache(raw: Record<string, unknown>): Record<string, CacheSlot> {
  return Object.fromEntries(
    Object.entries(raw).map(([key, v]) => [key, isLegacyEntry(v) ? { ja: v } : ((v ?? {}) as CacheSlot)]),
  );
}

export function buildPrompt(f: FunctionChange, lang: Lang): string {
  const clip = (s: string) => (s.length > MAX_TEXT_CHARS ? s.slice(0, MAX_TEXT_CHARS) + ELLIPSIS[lang].clip : s);
  const diff = clipLines(f.diff, MAX_DIFF_LINES, lang);
  const L = INTERPRET[lang];
  const history = f.intents
    .slice(-MAX_INTENTS)
    .map((it, i) => {
      const said = [...it.assistantText];
      const last = said.pop();
      return [
        L.edit(i + 1),
        last ? `${L.lastSaid}: ${clip(last)}` : null,
        ...said.map((t) => `${L.earlierSaid}: ${clip(t)}`),
        it.prompt ? `${L.userPrompt}: ${clip(it.prompt)}` : null,
      ]
        .filter(Boolean)
        .join("\n");
    })
    .join("\n\n");

  return L.body(f, diff, history || L.noHistory);
}

export class Interpreter {
  private cache: Record<string, CacheSlot> | null = null;
  private inflight = new Map<string, Promise<string>>();
  private readonly cachePath: string;

  constructor(
    private readonly root: string,
    gitDir: string,
    private readonly run: ClaudeRunner = claudeOnce,
  ) {
    this.cachePath = join(gitDir, "review-tools", "interpretations.json");
  }

  /** プロンプトを変えたら上げる（古いキャッシュを使わないため） */
  static readonly PROMPT_VERSION = 2;

  /** どの変更か（言語は含めない。言語ごとの解釈はこのキーの中に持つ） */
  static keyOf(f: FunctionChange): string {
    return Bun.hash(`${Interpreter.PROMPT_VERSION}\0${f.file}\0${f.name}\0${f.diff}`).toString(16);
  }

  private async load(): Promise<Record<string, CacheSlot>> {
    if (!this.cache) {
      const file = Bun.file(this.cachePath);
      this.cache = normalizeCache((await file.exists()) ? await file.json() : {});
    }
    return this.cache!;
  }

  async get(f: FunctionChange, lang: Lang): Promise<string | null> {
    return (await this.load())[Interpreter.keyOf(f)]?.[lang]?.text ?? null;
  }

  async interpret(f: FunctionChange, lang: Lang): Promise<string> {
    const key = Interpreter.keyOf(f);
    const cached = await this.get(f, lang);
    if (cached) return cached;
    // 同じ変更でも言語が違えば別の依頼
    const flight = `${lang}\0${key}`;
    let p = this.inflight.get(flight);
    if (!p) {
      p = (async () => {
        const text = await this.run(buildPrompt(f, lang), { cwd: this.root, model: MODEL });
        const cache = await this.load();
        cache[key] = { ...cache[key], [lang]: { text, createdAt: new Date().toISOString() } };
        await mkdir(join(this.cachePath, ".."), { recursive: true });
        await Bun.write(this.cachePath, JSON.stringify(cache, null, 2));
        return text;
      })().finally(() => this.inflight.delete(flight));
      this.inflight.set(flight, p);
    }
    return p;
  }
}
