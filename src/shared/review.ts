// レビュー状態に関する純粋関数（UI から使う）。

import type { FunctionChange, IntentRecord } from "./types";

export const keyOf = (f: Pick<FunctionChange, "file" | "name">) => `${f.file}::${f.name}`;

/** 差分が変わったら「確認済み」を外すための指紋 */
export function fingerprint(f: Pick<FunctionChange, "file" | "name" | "diff">): string {
  let h = 0;
  for (let i = 0; i < f.diff.length; i++) h = (Math.imul(31, h) + f.diff.charCodeAt(i)) | 0;
  return `${keyOf(f)}::${h}`;
}

/**
 * 一覧で current から delta 方向に進んだ次の位置（端で一周する）。
 * skip が true を返す要素は飛ばす。該当がなければ -1。
 */
export function nextIndex<T>(items: T[], current: number, delta: number, skip: (item: T) => boolean = () => false): number {
  const n = items.length;
  for (let step = 1; step <= n; step++) {
    const i = (((current + delta * step) % n) + n) % n;
    if (!skip(items[i]!)) return i;
  }
  return -1;
}

/** 同じ指示・同じ発言の編集はまとめる（新しい順） */
export function dedupeIntents(intents: IntentRecord[]): (IntentRecord & { count: number })[] {
  const out: (IntentRecord & { count: number })[] = [];
  for (const it of [...intents].reverse()) {
    const prev = out.find(
      (x) => x.prompt === it.prompt && x.assistantText.join("\n") === it.assistantText.join("\n"),
    );
    if (prev) prev.count++;
    else out.push({ ...it, count: 1 });
  }
  return out;
}
