// テスト用の一時リポジトリとセッションログを作る。

import { mkdtemp, mkdir, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

export async function tempDir(prefix = "review-tools-"): Promise<{ path: string; cleanup: () => Promise<void> }> {
  // macOS の /var → /private/var のようなシンボリックリンクを解決しておく（git が返すパスと揃える）
  const path = await realpath(await mkdtemp(join(tmpdir(), prefix)));
  return { path, cleanup: () => rm(path, { recursive: true, force: true }) };
}

export async function sh(cwd: string, ...cmd: string[]): Promise<string> {
  const p = Bun.spawn(cmd, { cwd, stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  if (code !== 0) throw new Error(`${cmd.join(" ")}: ${err}`);
  return out;
}

export async function writeFile(root: string, rel: string, content: string) {
  await mkdir(dirname(join(root, rel)), { recursive: true });
  await Bun.write(join(root, rel), content);
}

export async function initRepo(root: string, files: Record<string, string>) {
  await sh(root, "git", "init", "-q");
  for (const [rel, content] of Object.entries(files)) await writeFile(root, rel, content);
  await sh(root, "git", "add", "-A");
  await sh(root, "git", "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "base");
}

/** Claude Code のセッションログ（jsonl）を組み立てる。各エントリは直前のエントリを親に持つ */
export class TranscriptBuilder {
  private entries: Record<string, unknown>[] = [];
  private last: string | null = null;
  private n = 0;
  private clock = Date.parse("2026-12-01T00:00:00Z");

  constructor(
    private readonly sessionId = "session-1",
    private readonly cwd = "/work",
  ) {}

  private push(entry: Record<string, unknown>): string {
    const uuid = `${this.sessionId}-u${++this.n}`;
    this.clock += 1000;
    this.entries.push({
      ...entry,
      uuid,
      parentUuid: this.last,
      sessionId: this.sessionId,
      cwd: this.cwd,
      timestamp: new Date(this.clock).toISOString(),
    });
    this.last = uuid;
    return uuid;
  }

  prompt(text: string, extra: Record<string, unknown> = {}) {
    this.push({ type: "user", message: { role: "user", content: text }, ...extra });
    return this;
  }

  say(text: string) {
    this.push({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text }] } });
    return this;
  }

  think(thinking: string) {
    this.push({ type: "assistant", message: { role: "assistant", content: [{ type: "thinking", thinking, signature: "x" }] } });
    return this;
  }

  /** ツール呼び出しと、その結果（成功 / 失敗） */
  tool(name: string, input: Record<string, unknown>, opts: { error?: boolean } = {}) {
    const id = `toolu_${this.n + 1}`;
    this.push({ type: "assistant", message: { role: "assistant", content: [{ type: "tool_use", id, name, input }] } });
    this.push({
      type: "user",
      message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, is_error: !!opts.error, content: "ok" }] },
    });
    return this;
  }

  edit(file: string, old_string: string, new_string: string, opts: { error?: boolean } = {}) {
    return this.tool("Edit", { file_path: file, old_string, new_string, replace_all: false }, opts);
  }

  write(file: string, content: string) {
    return this.tool("Write", { file_path: file, content });
  }

  toJsonl(): string {
    return this.entries.map((e) => JSON.stringify(e)).join("\n") + "\n";
  }
}
