// Claude Code のセッションログ (~/.claude/projects/**/*.jsonl) から、
// 対象リポジトリへの編集とその直前の意図（指示・Claude の発言）を取り出す。
// jsonl は Claude Code の内部形式なので、読めない行は黙って飛ばす。

import { Glob } from "bun";
import { homedir } from "node:os";
import { join } from "node:path";
import { stat } from "node:fs/promises";
import type { EditTool, Intent } from "../shared/types";

export interface EditRecord {
  sessionId: string;
  /** セッションの作業ディレクトリ */
  cwd: string | null;
  uuid: string;
  timestamp: string;
  tool: EditTool;
  /** 絶対パス */
  file: string;
  oldText: string;
  newText: string;
  intent: Intent;
}

interface Entry {
  type?: string;
  uuid?: string;
  parentUuid?: string | null;
  sessionId?: string;
  cwd?: string;
  timestamp?: string;
  isMeta?: boolean;
  isCompactSummary?: boolean;
  message?: { role?: string; content?: unknown };
}

type Block = { type?: string; text?: string; thinking?: string; name?: string; id?: string; input?: any; tool_use_id?: string; is_error?: boolean };

const MAX_ASSISTANT_TEXTS = 3;

function blocks(entry: Entry): Block[] {
  const c = entry.message?.content;
  return Array.isArray(c) ? (c as Block[]) : [];
}

function stripReminders(text: string): string {
  return text.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, "").trim();
}

/** 人間が打った指示なら本文、そうでなければ null */
function promptText(entry: Entry): string | null {
  if (entry.type !== "user" || entry.isMeta || entry.isCompactSummary) return null;
  const c = entry.message?.content;
  if (typeof c === "string") return stripReminders(c) || null;
  const bs = blocks(entry);
  if (bs.some((b) => b.type === "tool_result")) return null;
  const text = bs
    .filter((b) => b.type === "text" && b.text)
    .map((b) => stripReminders(b.text!))
    .join("\n")
    .trim();
  return text || null;
}

function intentFor(start: Entry, byUuid: Map<string, Entry>): Intent {
  const texts: string[] = [];
  let prompt: string | null = null;
  let cur: Entry | undefined = start;
  const seen = new Set<string>();
  while (cur && cur.uuid && !seen.has(cur.uuid)) {
    seen.add(cur.uuid);
    if (cur.type === "assistant") {
      // ツール呼び出しの合間の発言は thinking ブロック（要約）として残ることがあるので両方拾う
      const t = blocks(cur)
        .map((b) => (b.type === "text" ? b.text : b.type === "thinking" ? b.thinking : undefined)?.trim())
        .filter((s): s is string => !!s);
      texts.unshift(...t);
    } else {
      prompt = promptText(cur);
      if (prompt) break;
    }
    cur = cur.parentUuid ? byUuid.get(cur.parentUuid) : undefined;
  }
  return { prompt, assistantText: texts.slice(-MAX_ASSISTANT_TEXTS) };
}

function editsOf(block: Block): { tool: EditTool; file: string; oldText: string; newText: string }[] {
  const input = block.input ?? {};
  const file = input.file_path;
  if (typeof file !== "string") return [];
  switch (block.name) {
    case "Edit":
      return [{ tool: "Edit", file, oldText: input.old_string ?? "", newText: input.new_string ?? "" }];
    case "MultiEdit":
      return (Array.isArray(input.edits) ? input.edits : []).map((e: any) => ({
        tool: "MultiEdit" as const,
        file,
        oldText: e.old_string ?? "",
        newText: e.new_string ?? "",
      }));
    case "Write":
      return [{ tool: "Write", file, oldText: "", newText: input.content ?? "" }];
    default:
      return [];
  }
}

export function defaultProjectsDir(): string {
  return join(homedir(), ".claude", "projects");
}

const withSlash = (root: string) => (root.endsWith("/") ? root : root + "/");

/** セッションログ 1 本（jsonl の中身）から、root 配下への成功した編集を取り出す（純粋関数） */
export function editsFromTranscript(raw: string, root: string): EditRecord[] {
  const prefix = withSlash(root);
  const entries: Entry[] = [];
  for (const line of raw.split("\n")) {
    if (!line) continue;
    try {
      entries.push(JSON.parse(line));
    } catch {
      // 書き込み途中の行など
    }
  }
  const byUuid = new Map<string, Entry>();
  const failed = new Set<string>();
  for (const e of entries) {
    if (e.uuid) byUuid.set(e.uuid, e);
    for (const b of blocks(e)) if (b.type === "tool_result" && b.is_error && b.tool_use_id) failed.add(b.tool_use_id);
  }

  const records: EditRecord[] = [];
  for (const e of entries) {
    if (e.type !== "assistant" || !e.uuid) continue;
    for (const b of blocks(e)) {
      if (b.type !== "tool_use" || (b.id && failed.has(b.id))) continue;
      const edits = editsOf(b).filter((x) => x.file.startsWith(prefix));
      if (edits.length === 0) continue;
      const intent = intentFor(e, byUuid);
      for (const x of edits) {
        records.push({ ...x, sessionId: e.sessionId ?? "", cwd: e.cwd ?? null, uuid: e.uuid, timestamp: e.timestamp ?? "", intent });
      }
    }
  }
  return records;
}

/** root 配下のファイルへの編集を、直近 sinceDays 日のセッションから集める（古い順）。 */
export async function collectEdits(
  root: string,
  sinceDays: number,
  projects: string = defaultProjectsDir(),
): Promise<EditRecord[]> {
  const cutoff = Date.now() - sinceDays * 24 * 60 * 60 * 1000;
  const prefix = withSlash(root);
  const records: EditRecord[] = [];
  // Claude Code を使ったことがない環境ではディレクトリ自体がない
  if (!(await stat(projects).catch(() => null))?.isDirectory()) return records;

  for await (const rel of new Glob("**/*.jsonl").scan({ cwd: projects, onlyFiles: true })) {
    const path = join(projects, rel);
    if ((await stat(path)).mtimeMs < cutoff) continue;
    const raw = await Bun.file(path).text();
    // JSON 中のパスは "/" がエスケープされないので文字列検索で足切りできる
    if (!raw.includes(prefix)) continue;
    records.push(...editsFromTranscript(raw, root));
  }
  return records.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
}
