// 差分を関数ごとにまとめ、それぞれに対応する Claude Code の編集（意図）を紐付ける。
// I/O は analyze / analyzeFile に閉じ込め、振り分けと照合は純粋関数で行う。

import { join } from "node:path";
import { TOP_LEVEL, WHOLE_FILE, type ChangeStatus, type FunctionChange, type Report } from "../shared/types";
import { collectDiff, resolveBase, showAtBase, type FileDiff } from "./git";
import { extractFunctions, innermostAt, languageOf, type FunctionSpan } from "./functions";
import { changedOffsets, functionDiff, linesOf, MIN_MATCH_LENGTH, touches } from "./lineDiff";
import { collectEdits, defaultProjectsDir, type EditRecord } from "./transcript";

/** 1 つの関数（またはトップレベル / ファイル全体）に属する変更行 */
export interface LineGroup {
  name: string;
  /** 新ファイル側で追加された行番号 */
  added: number[];
  /** 旧ファイル側で削除された行番号 */
  removed: number[];
  /** ハンク番号ごとの、この関数に属する行 */
  parts: Map<number, { header: string; lines: string[] }>;
}

/** 差分の各行を、それを含む最も内側の関数に振り分ける。空行だけのグループは捨てる */
export function groupByFunction(
  fd: FileDiff,
  oldSpans: FunctionSpan[],
  newSpans: FunctionSpan[],
  supported: boolean,
): LineGroup[] {
  const nameAt = (spans: FunctionSpan[], line: number) =>
    supported ? (innermostAt(spans, line)?.name ?? TOP_LEVEL) : WHOLE_FILE;

  const groups = new Map<string, LineGroup>();
  const group = (name: string) => {
    let g = groups.get(name);
    if (!g) groups.set(name, (g = { name, added: [], removed: [], parts: new Map() }));
    return g;
  };

  fd.hunks.forEach((h, idx) => {
    let o = h.oldStart;
    let n = h.newStart;
    for (const line of h.lines) {
      const removed = line.startsWith("-");
      const g = group(removed ? nameAt(oldSpans, o) : nameAt(newSpans, n));
      let part = g.parts.get(idx);
      if (!part) g.parts.set(idx, (part = { header: `@@ -${o} +${n} @@`, lines: [] }));
      part.lines.push(line);
      if (removed) g.removed.push(o++);
      else g.added.push(n++);
    }
  });

  return [...groups.values()].filter((g) =>
    [...g.parts.values()].some((p) => p.lines.some((l) => l.slice(1).trim() !== "")),
  );
}

/** その編集がこのグループの変更行を作った（または消した）か */
export function editMatches(
  edit: Pick<EditRecord, "tool" | "oldText" | "newText">,
  g: Pick<LineGroup, "added" | "removed">,
  newContent: string,
  oldContent: string,
  span: FunctionSpan | undefined,
): boolean {
  const { added, removed } = changedOffsets(edit.oldText, edit.newText);
  if (added.length > 0) {
    if (touches(newContent, edit.newText, added, g.added)) return true;
  } else if (removed.length > 0) {
    // 行を消すだけの編集は、base 側で消えた行と照合する
    if (touches(oldContent, edit.oldText, removed, g.removed)) return true;
  }
  // Write の後に Edit された場合でも、関数の今の本文が Write 内容に含まれていれば紐付ける
  if (edit.tool === "Write" && span) {
    const body = linesOf(newContent, span.startLine, span.endLine);
    return body.trim().length >= MIN_MATCH_LENGTH && edit.newText.includes(body);
  }
  return false;
}

export interface FileInput {
  fd: FileDiff;
  oldContent: string;
  newContent: string;
  oldSpans: FunctionSpan[];
  newSpans: FunctionSpan[];
  /** このファイルへの編集だけ */
  edits: EditRecord[];
}

/** 1 ファイル分の差分を関数ごとの変更にする（純粋関数） */
export function buildFunctionChanges({ fd, oldContent, newContent, oldSpans, newSpans, edits }: FileInput): FunctionChange[] {
  const path = (fd.newPath ?? fd.oldPath)!;
  const supported = languageOf(path) !== null;
  const oldByName = new Map(oldSpans.map((s) => [s.name, s]));
  const newByName = new Map(newSpans.map((s) => [s.name, s]));
  const textOf = (content: string, s: FunctionSpan | undefined) =>
    s ? linesOf(content, s.startLine, s.endLine) + "\n" : "";

  return groupByFunction(fd, oldSpans, newSpans, supported).map((g) => {
    const oldSpan = oldByName.get(g.name);
    const newSpan = newByName.get(g.name);
    const isFunction = g.name !== TOP_LEVEL && g.name !== WHOLE_FILE;
    const inOld = isFunction ? !!oldSpan : fd.oldPath !== null;
    const inNew = isFunction ? !!newSpan : fd.newPath !== null;
    const status: ChangeStatus = inOld && inNew ? "modified" : inNew ? "added" : "deleted";
    const firstHunk = fd.hunks[[...g.parts.keys()][0] ?? 0];
    const line = g.added[0] ?? newSpan?.startLine ?? Math.max(firstHunk?.newStart ?? 1, 1);

    return {
      file: path,
      name: g.name,
      status,
      line,
      diff:
        oldSpan || newSpan
          ? functionDiff(textOf(oldContent, oldSpan), textOf(newContent, newSpan), oldSpan?.startLine ?? 0, newSpan?.startLine ?? 0)
          : [...g.parts.values()].map((p) => [p.header, ...p.lines].join("\n")).join("\n"),
      intents: edits
        .filter((e) => editMatches(e, g, newContent, oldContent, newSpan))
        .map((e) => ({ ...e.intent, timestamp: e.timestamp, sessionId: e.sessionId, cwd: e.cwd, tool: e.tool })),
    };
  });
}

async function analyzeFile(root: string, base: string, fd: FileDiff, edits: EditRecord[]): Promise<FunctionChange[]> {
  const path = (fd.newPath ?? fd.oldPath)!;
  const newContent = fd.newPath ? await Bun.file(join(root, fd.newPath)).text() : "";
  const oldContent = fd.oldPath ? ((await showAtBase(root, base, fd.oldPath)) ?? "") : "";
  return buildFunctionChanges({
    fd,
    oldContent,
    newContent,
    oldSpans: fd.oldPath ? await extractFunctions(fd.oldPath, oldContent) : [],
    newSpans: fd.newPath ? await extractFunctions(fd.newPath, newContent) : [],
    edits: edits.filter((e) => e.file === join(root, path)),
  });
}

export interface AnalyzeOptions {
  base?: string;
  /** セッションログを遡る日数 */
  sinceDays?: number;
  /** セッションログの置き場所（テスト用に差し替え可能） */
  projectsDir?: string;
}

export async function analyze(root: string, opts: AnalyzeOptions = {}): Promise<Report> {
  const baseRef = opts.base ?? "HEAD";
  const base = await resolveBase(root, baseRef);
  const [diff, edits] = await Promise.all([
    collectDiff(root, base),
    collectEdits(root, opts.sinceDays ?? 7, opts.projectsDir ?? defaultProjectsDir()),
  ]);
  const functions = (await Promise.all(diff.map((fd) => analyzeFile(root, base, fd, edits)))).flat();
  return { root, base: baseRef, generatedAt: new Date().toISOString(), functions };
}
