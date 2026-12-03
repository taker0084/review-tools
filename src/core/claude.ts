// claude CLI をヘッドレス (-p) で呼ぶ。
// ユーザー設定（フック・プラグイン）と MCP は読まず、セッションも保存しない。
// 認証はいつもの Claude Code のログインをそのまま使う。

const ONCE_TIMEOUT_MS = 120_000;
const STREAM_TIMEOUT_MS = 600_000;

/** 対象リポジトリのフックや通知を動かさないための共通フラグ */
const ISOLATION_FLAGS = ["--setting-sources", "", "--strict-mcp-config", "--no-session-persistence"];

export interface ClaudeOptions {
  cwd: string;
  model?: string;
  /** 使わせるツール。空なら一切使わせない */
  tools?: string[];
  /** claude 実行ファイル（テスト用に差し替え可能。既定は環境変数 REVIEW_TOOLS_CLAUDE か PATH 上の claude） */
  bin?: string;
}

export interface StreamOptions extends ClaudeOptions {
  /** このセッションの続きとして聞く（元のセッションは変えずに分岐する） */
  resume?: string;
  /** 中断用 */
  signal?: AbortSignal;
}

/** ストリーミングで届くもの */
export type StreamEvent = { type: "text"; text: string } | { type: "tool"; name: string };

const defaultBin = () => process.env.REVIEW_TOOLS_CLAUDE ?? "claude";

export function buildArgs(opts: StreamOptions, format: "json" | "stream-json"): string[] {
  return [
    opts.bin ?? defaultBin(),
    "-p",
    "--output-format",
    format,
    ...(format === "stream-json" ? ["--include-partial-messages", "--verbose"] : []),
    "--tools",
    (opts.tools ?? []).join(","),
    ...ISOLATION_FLAGS,
    ...(opts.model ? ["--model", opts.model] : []),
    ...(opts.resume ? ["--resume", opts.resume, "--fork-session"] : []),
  ];
}

const failure = (code: number | null, detail: string) =>
  new Error(`claude -p failed (exit ${code}): ${detail.trim().slice(0, 300)}`);

export async function claudeOnce(prompt: string, opts: ClaudeOptions): Promise<string> {
  const proc = Bun.spawn(buildArgs(opts, "json"), {
    cwd: opts.cwd,
    stdin: new Blob([prompt]),
    stdout: "pipe",
    stderr: "pipe",
  });
  const timer = setTimeout(() => proc.kill(), ONCE_TIMEOUT_MS);
  try {
    const [out, err, code] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    let parsed: { result?: string; is_error?: boolean } | null = null;
    try {
      parsed = JSON.parse(out);
    } catch {
      // JSON 以外（起動失敗など）は下で stderr ごと報告する
    }
    if (code !== 0 || !parsed || parsed.is_error || typeof parsed.result !== "string") {
      throw failure(code, String(parsed?.result ?? (err || out)));
    }
    return parsed.result.trim();
  } finally {
    clearTimeout(timer);
  }
}

/** stream-json の 1 行を、画面に出すイベントに変換する（関係ない行は null） */
export function parseStreamLine(line: string): StreamEvent | { type: "result"; isError: boolean; result: string } | null {
  let d: any;
  try {
    d = JSON.parse(line);
  } catch {
    return null;
  }
  if (d?.type === "stream_event") {
    const ev = d.event;
    if (ev?.type === "content_block_delta" && ev.delta?.type === "text_delta") return { type: "text", text: ev.delta.text };
    if (ev?.type === "content_block_start" && ev.content_block?.type === "tool_use")
      return { type: "tool", name: String(ev.content_block.name) };
  }
  if (d?.type === "result") return { type: "result", isError: !!d.is_error, result: String(d.result ?? "") };
  return null;
}

/** 回答を少しずつ返す。失敗したら例外。signal で中断するとプロセスを止める */
export async function* claudeStream(prompt: string, opts: StreamOptions): AsyncGenerator<StreamEvent> {
  const proc = Bun.spawn(buildArgs(opts, "stream-json"), {
    cwd: opts.cwd,
    stdin: new Blob([prompt]),
    stdout: "pipe",
    stderr: "pipe",
  });
  const kill = () => proc.kill();
  opts.signal?.addEventListener("abort", kill);
  const timer = setTimeout(kill, STREAM_TIMEOUT_MS);
  const stderr = new Response(proc.stderr).text();

  let result: { isError: boolean; result: string } | null = null;
  try {
    const decoder = new TextDecoder();
    let buf = "";
    for await (const chunk of proc.stdout) {
      buf += decoder.decode(chunk, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf("\n")) !== -1) {
        const ev = parseStreamLine(buf.slice(0, nl));
        buf = buf.slice(nl + 1);
        if (!ev) continue;
        if (ev.type === "result") result = ev;
        else yield ev;
      }
    }
    const code = await proc.exited;
    if (opts.signal?.aborted) return;
    if (code !== 0 || !result || result.isError) throw failure(code, result?.result || (await stderr));
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener("abort", kill);
    if (proc.exitCode === null) proc.kill();
  }
}
