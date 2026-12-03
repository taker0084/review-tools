import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { buildPrompt, Interpreter, type ClaudeRunner } from "../src/core/interpret";
import type { FunctionChange } from "../src/shared/types";
import { tempDir } from "./helpers";

const fn = (diff = "@@ -1 +1 @@\n-a\n+b"): FunctionChange => ({
  file: "src/a.ts",
  name: "Cart.add",
  status: "modified",
  line: 1,
  diff,
  intents: [
    {
      prompt: "数量チェックを入れて",
      assistantText: ["まず読みます", "0 以下を弾きます"],
      timestamp: "t",
      sessionId: "s",
      cwd: null,
      tool: "Edit",
    },
  ],
});

describe("buildPrompt", () => {
  test("差分と、編集直前の発言を「最も重要」として含める", () => {
    const p = buildPrompt(fn());
    expect(p).toContain("src/a.ts");
    expect(p).toContain("`Cart.add`");
    expect(p).toContain("-a\n+b");
    expect(p).toContain("編集の直前の Claude の発言（最も重要）: 0 以下を弾きます");
    expect(p).toContain("それ以前の Claude の発言: まず読みます");
    expect(p).toContain("元になったユーザーの指示: 数量チェックを入れて");
  });

  test("意図がなければその旨を書く", () => {
    expect(buildPrompt({ ...fn(), intents: [] })).toContain("編集記録が見つからない");
  });

  test("長い差分は省略する", () => {
    const long = ["@@ -1 +1 @@", ...Array.from({ length: 400 }, (_, i) => `+line${i}`)].join("\n");
    const p = buildPrompt(fn(long));
    expect(p).toContain("行省略");
    expect(p).not.toContain("+line399");
  });
});

describe("Interpreter", () => {
  let dir: Awaited<ReturnType<typeof tempDir>>;
  let calls: string[];
  const runner: ClaudeRunner = async (prompt) => {
    calls.push(prompt);
    await Bun.sleep(5);
    return `解釈${calls.length}`;
  };

  beforeEach(async () => {
    dir = await tempDir();
    calls = [];
  });
  afterEach(() => dir.cleanup());

  test("同じ差分は 1 回だけ生成し、ファイルにキャッシュする", async () => {
    const it = new Interpreter(dir.path, dir.path, runner);
    expect(await it.get(fn())).toBeNull();
    expect(await it.interpret(fn())).toBe("解釈1");
    expect(await it.interpret(fn())).toBe("解釈1");
    expect(calls).toHaveLength(1);

    // 別インスタンス（サーバー再起動）でもキャッシュが効く
    const again = new Interpreter(dir.path, dir.path, runner);
    expect(await again.get(fn())).toBe("解釈1");
    expect(await Bun.file(join(dir.path, "review-tools", "interpretations.json")).exists()).toBe(true);
  });

  test("差分が変われば作り直す", async () => {
    const it = new Interpreter(dir.path, dir.path, runner);
    await it.interpret(fn());
    expect(await it.interpret(fn("@@ -1 +1 @@\n-a\n+c"))).toBe("解釈2");
  });

  test("同時の依頼は 1 回にまとめる", async () => {
    const it = new Interpreter(dir.path, dir.path, runner);
    const [a, b] = await Promise.all([it.interpret(fn()), it.interpret(fn())]);
    expect([a, b]).toEqual(["解釈1", "解釈1"]);
    expect(calls).toHaveLength(1);
  });

  test("失敗はキャッシュせず、次の依頼で再試行できる", async () => {
    let fail = true;
    const flaky: ClaudeRunner = async () => {
      if (fail) throw new Error("boom");
      return "ok";
    };
    const it = new Interpreter(dir.path, dir.path, flaky);
    await expect(it.interpret(fn())).rejects.toThrow("boom");
    fail = false;
    expect(await it.interpret(fn())).toBe("ok");
  });
});
