// 関数ごとの「この変更は何をしているか」を Claude に要約させ、差分の内容ごとにキャッシュする。
// キャッシュは対象リポジトリの .git/review-tools/ に置く（コミットされない）。

import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { FunctionChange } from "../shared/types";
import { claudeOnce, type ClaudeOptions } from "./claude";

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

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n) + "…（省略）" : s);

export function buildPrompt(f: FunctionChange): string {
  const diffLines = f.diff.split("\n");
  const diff =
    diffLines.length > MAX_DIFF_LINES
      ? [...diffLines.slice(0, MAX_DIFF_LINES), `…（残り ${diffLines.length - MAX_DIFF_LINES} 行省略）`].join("\n")
      : f.diff;
  const history = f.intents
    .slice(-MAX_INTENTS)
    .map((it, i) => {
      const said = [...it.assistantText];
      const last = said.pop();
      return [
        `### 編集 ${i + 1}`,
        last ? `編集の直前の Claude の発言（最も重要）: ${clip(last, MAX_TEXT_CHARS)}` : null,
        ...said.map((t) => `それ以前の Claude の発言: ${clip(t, MAX_TEXT_CHARS)}`),
        it.prompt ? `元になったユーザーの指示: ${clip(it.prompt, MAX_TEXT_CHARS)}` : null,
      ]
        .filter(Boolean)
        .join("\n");
    })
    .join("\n\n");

  return `あなたはコードレビューの補助です。以下は ${f.file} の \`${f.name}\` に対する変更（状態: ${f.status}）と、その変更を書いたときの Claude Code のやり取りの抜粋です。

この変更を、レビューする人向けに日本語で説明してください。
- 1 文目: この変更が何をしているか（コードの振る舞いとして）
- 2 文目: なぜそうしたか。やり取り（特に「編集の直前の Claude の発言」）から読み取れる場合だけ書き、読み取れなければ 2 文目は書かない
- 合計 120 字程度まで。前置き・見出し・箇条書き・やり取りそのものへの言及（「やり取りには〜」など）は不要

## 差分
\`\`\`diff
${diff}
\`\`\`

## やり取り
${history || "（なし: Claude Code の編集記録が見つからない変更）"}
`;
}

export class Interpreter {
  private cache: Record<string, CacheEntry> | null = null;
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

  static keyOf(f: FunctionChange): string {
    return Bun.hash(`${Interpreter.PROMPT_VERSION}\0${f.file}\0${f.name}\0${f.diff}`).toString(16);
  }

  private async load(): Promise<Record<string, CacheEntry>> {
    if (!this.cache) {
      const file = Bun.file(this.cachePath);
      this.cache = (await file.exists()) ? await file.json() : {};
    }
    return this.cache!;
  }

  async get(f: FunctionChange): Promise<string | null> {
    return (await this.load())[Interpreter.keyOf(f)]?.text ?? null;
  }

  async interpret(f: FunctionChange): Promise<string> {
    const key = Interpreter.keyOf(f);
    const cached = await this.get(f);
    if (cached) return cached;
    let p = this.inflight.get(key);
    if (!p) {
      p = (async () => {
        const text = await this.run(buildPrompt(f), { cwd: this.root, model: MODEL });
        const cache = await this.load();
        cache[key] = { text, createdAt: new Date().toISOString() };
        await mkdir(join(this.cachePath, ".."), { recursive: true });
        await Bun.write(this.cachePath, JSON.stringify(cache, null, 2));
        return text;
      })().finally(() => this.inflight.delete(key));
      this.inflight.set(key, p);
    }
    return p;
  }
}
