// 行単位の差分・照合に関する純粋関数。

import { diffLines } from "diff";

/** これより短いテキストは出現位置の照合に使わない（"}" などの誤一致を防ぐ） */
export const MIN_MATCH_LENGTH = 3;

/** content の from〜to 行目（1 始まり、両端含む） */
export function linesOf(content: string, from: number, to: number): string {
  return content.split("\n").slice(from - 1, to).join("\n");
}

/** text が content 中に現れる箇所の開始行（1 始まり） */
export function startLines(content: string, text: string): number[] {
  const starts: number[] = [];
  if (text.trim().length < MIN_MATCH_LENGTH) return starts;
  let i = content.indexOf(text);
  while (i !== -1) {
    starts.push(content.slice(0, i).split("\n").length);
    i = content.indexOf(text, i + 1);
  }
  return starts;
}

/**
 * oldText → newText で実際に変わった行の位置（それぞれの先頭からの 0 始まりの行オフセット）。
 * 両方に含まれる行（挿入位置の目印など）は除く。
 */
export function changedOffsets(oldText: string, newText: string): { added: number[]; removed: number[] } {
  const added: number[] = [];
  const removed: number[] = [];
  let a = 0;
  let r = 0;
  for (const part of diffLines(oldText, newText)) {
    const n = part.count ?? 0;
    if (part.added) for (let i = 0; i < n; i++) added.push(a++);
    else if (part.removed) for (let i = 0; i < n; i++) removed.push(r++);
    else {
      a += n;
      r += n;
    }
  }
  return { added, removed };
}

/** content 中の text の各出現位置で、offsets の行のどれかが lines に含まれるか */
export function touches(content: string, text: string, offsets: number[], lines: number[]): boolean {
  const set = new Set(lines);
  return startLines(content, text).some((start) => offsets.some((o) => set.has(start + o)));
}

/** 旧版と新版を丸ごと比べた unified 形式の差分（変更のない行も " " 付きで含める） */
export function functionDiff(oldText: string, newText: string, oldStart: number, newStart: number): string {
  const out = [`@@ -${oldStart} +${newStart} @@`];
  for (const part of diffLines(oldText, newText)) {
    const prefix = part.added ? "+" : part.removed ? "-" : " ";
    const body = part.value.endsWith("\n") ? part.value.slice(0, -1) : part.value;
    for (const l of body.split("\n")) out.push(prefix + l);
  }
  return out.join("\n");
}
