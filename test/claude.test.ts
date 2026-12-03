// 本物の claude は呼ばず、同じ入出力をする偽のスクリプトで claudeOnce を確かめる。

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmod } from "node:fs/promises";
import { join } from "node:path";
import { buildArgs, claudeOnce, claudeStream, parseStreamLine, type StreamEvent } from "../src/core/claude";
import { tempDir } from "./helpers";

let dir: Awaited<ReturnType<typeof tempDir>>;
let fake: string;

beforeAll(async () => {
  dir = await tempDir();
  fake = join(dir.path, "fake-claude");
  // 受け取った引数と標準入力を result に入れて返す。FAIL を含む入力ではエラーを返す
  await Bun.write(
    fake,
    `#!/usr/bin/env bun
const input = await new Response(Bun.stdin.stream()).text();
if (input.includes("CRASH")) { console.error("boom"); process.exit(3); }
const isError = input.includes("FAIL");
if (process.argv.includes("stream-json")) {
  const out = (o) => console.log(JSON.stringify(o));
  out({ type: "system", subtype: "init" });
  out({ type: "stream_event", event: { type: "content_block_start", content_block: { type: "tool_use", name: "Read" } } });
  for (const t of ["こん", "にちは"]) out({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: t } } });
  if (input.includes("SLOW")) await Bun.sleep(10_000);
  out({ type: "result", is_error: isError, result: isError ? "stream failed" : "こんにちは" });
  process.exit(0);
}
console.log(JSON.stringify({ is_error: isError, result: isError ? "api error" : JSON.stringify({ args: process.argv.slice(2), input, cwd: process.cwd() }) }));
`,
  );
  await chmod(fake, 0o755);
});
afterAll(() => dir.cleanup());

describe("claudeOnce", () => {
  test("プロンプトを標準入力で渡し、ツールなし・設定とセッションを読み書きしない引数で呼ぶ", async () => {
    const out = JSON.parse(await claudeOnce("こんにちは", { cwd: dir.path, model: "haiku", bin: fake }));
    expect(out.input).toBe("こんにちは");
    expect(out.cwd).toBe(dir.path);
    expect(out.args).toEqual([
      "-p",
      "--output-format",
      "json",
      "--tools",
      "",
      "--setting-sources",
      "",
      "--strict-mcp-config",
      "--no-session-persistence",
      "--model",
      "haiku",
    ]);
  });

  test("使わせるツールを指定できる", async () => {
    const out = JSON.parse(await claudeOnce("x", { cwd: dir.path, tools: ["Read", "Grep"], bin: fake }));
    expect(out.args.slice(3, 5)).toEqual(["--tools", "Read,Grep"]);
  });

  test("is_error の応答は例外になる", async () => {
    await expect(claudeOnce("FAIL", { cwd: dir.path, bin: fake })).rejects.toThrow("api error");
  });

  test("異常終了は stderr を含めて例外になる", async () => {
    await expect(claudeOnce("CRASH", { cwd: dir.path, bin: fake })).rejects.toThrow("boom");
  });
});

describe("buildArgs", () => {
  test("ストリーミングでは部分メッセージを出し、resume では元のセッションを分岐させる", () => {
    const args = buildArgs({ cwd: "/", bin: "claude", tools: ["Read"], resume: "sid" }, "stream-json");
    expect(args).toEqual([
      "claude", "-p", "--output-format", "stream-json", "--include-partial-messages", "--verbose",
      "--tools", "Read", "--setting-sources", "", "--strict-mcp-config", "--no-session-persistence",
      "--resume", "sid", "--fork-session",
    ]);
  });
});

describe("parseStreamLine", () => {
  test("テキストの差分・ツールの開始・結果だけを拾う", () => {
    expect(parseStreamLine(JSON.stringify({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: "x" } } }))).toEqual({ type: "text", text: "x" });
    expect(parseStreamLine(JSON.stringify({ type: "stream_event", event: { type: "content_block_start", content_block: { type: "tool_use", name: "Grep" } } }))).toEqual({ type: "tool", name: "Grep" });
    expect(parseStreamLine(JSON.stringify({ type: "result", is_error: false, result: "ok" }))).toEqual({ type: "result", isError: false, result: "ok" });
    expect(parseStreamLine(JSON.stringify({ type: "system", subtype: "hook_started" }))).toBeNull();
    expect(parseStreamLine("not json")).toBeNull();
  });
});

describe("claudeStream", () => {
  const collect = async (gen: AsyncGenerator<StreamEvent>) => {
    const out: StreamEvent[] = [];
    for await (const ev of gen) out.push(ev);
    return out;
  };

  test("ツールの実行とテキストを届いた順に返す", async () => {
    expect(await collect(claudeStream("q", { cwd: dir.path, bin: fake }))).toEqual([
      { type: "tool", name: "Read" },
      { type: "text", text: "こん" },
      { type: "text", text: "にちは" },
    ]);
  });

  test("結果がエラーなら、途中まで返したあとで例外", async () => {
    const seen: StreamEvent[] = [];
    await expect(
      (async () => {
        for await (const ev of claudeStream("FAIL", { cwd: dir.path, bin: fake })) seen.push(ev);
      })(),
    ).rejects.toThrow("stream failed");
    expect(seen.length).toBe(3);
  });

  test("中断するとプロセスを止めて静かに終わる", async () => {
    const ctrl = new AbortController();
    const started = Date.now();
    const seen: StreamEvent[] = [];
    for await (const ev of claudeStream("SLOW", { cwd: dir.path, bin: fake, signal: ctrl.signal })) {
      seen.push(ev);
      if (seen.length === 3) ctrl.abort();
    }
    expect(Date.now() - started).toBeLessThan(5000);
  });
});
