import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { buildPrompt, Interpreter, normalizeCache, type ClaudeRunner } from "../src/core/interpret";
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
    const p = buildPrompt(fn(), "ja");
    expect(p).toContain("src/a.ts");
    expect(p).toContain("`Cart.add`");
    expect(p).toContain("-a\n+b");
    expect(p).toContain("編集の直前の Claude の発言（最も重要）: 0 以下を弾きます");
    expect(p).toContain("それ以前の Claude の発言: まず読みます");
    expect(p).toContain("元になったユーザーの指示: 数量チェックを入れて");
  });

  test("意図がなければその旨を書く", () => {
    expect(buildPrompt({ ...fn(), intents: [] }, "ja")).toContain("編集記録が見つからない");
  });

  test("長い差分は省略する", () => {
    const long = ["@@ -1 +1 @@", ...Array.from({ length: 400 }, (_, i) => `+line${i}`)].join("\n");
    const p = buildPrompt(fn(long), "ja");
    expect(p).toContain("行省略");
    expect(p).not.toContain("+line399");
  });

  test("英語では英語で説明するよう頼み、見出しも英語にする", () => {
    const p = buildPrompt(fn(), "en");
    expect(p).toContain("Explain this change to the reviewer in English.");
    expect(p).toContain("What Claude said right before the edit (most important): 0 以下を弾きます");
    expect(p).toContain("The user's original instruction: 数量チェックを入れて");
    expect(p).not.toContain("日本語");
    expect(buildPrompt({ ...fn(), intents: [] }, "en")).toContain("no Claude Code edit record");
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

  test("言語ごとに別々に生成し、別々にキャッシュする", async () => {
    const it = new Interpreter(dir.path, dir.path, runner);
    expect(await it.interpret(fn(), "ja")).toBe("解釈1");
    expect(await it.get(fn(), "en")).toBeNull();
    expect(await it.interpret(fn(), "en")).toBe("解釈2");
    expect(await it.get(fn(), "ja")).toBe("解釈1");
    expect(calls[1]).toContain("in English");
  });

  test("英語対応より前のキャッシュ（解釈が直下にある形）は日本語として読み、英語は作り直す", async () => {
    const path = join(dir.path, "review-tools", "interpretations.json");
    await Bun.write(path, JSON.stringify({ [Interpreter.keyOf(fn())]: { text: "前からある解釈", createdAt: "t" } }));
    const it = new Interpreter(dir.path, dir.path, runner);
    expect(await it.get(fn(), "ja")).toBe("前からある解釈");
    expect(await it.get(fn(), "en")).toBeNull();
    expect(await it.interpret(fn(), "en")).toBe("解釈1");

    // 保存し直すと今の形になり、日本語の解釈も残る
    const saved = await Bun.file(path).json();
    expect(saved[Interpreter.keyOf(fn())]).toEqual({
      ja: { text: "前からある解釈", createdAt: "t" },
      en: { text: "解釈1", createdAt: expect.any(String) },
    });
  });

  test("同じ変更への日本語と英語の同時の依頼は、それぞれ 1 回ずつ生成する", async () => {
    const it = new Interpreter(dir.path, dir.path, runner);
    const [ja, en] = await Promise.all([it.interpret(fn(), "ja"), it.interpret(fn(), "en")]);
    expect(calls).toHaveLength(2);
    expect(calls.filter((p) => p.includes("in English"))).toHaveLength(1);
    expect(calls.filter((p) => p.includes("日本語で説明"))).toHaveLength(1);
    expect(await it.get(fn(), "ja")).toBe(ja);
    expect(await it.get(fn(), "en")).toBe(en);
  });

  test("同じ差分は 1 回だけ生成し、ファイルにキャッシュする", async () => {
    const it = new Interpreter(dir.path, dir.path, runner);
    expect(await it.get(fn(), "ja")).toBeNull();
    expect(await it.interpret(fn(), "ja")).toBe("解釈1");
    expect(await it.interpret(fn(), "ja")).toBe("解釈1");
    expect(calls).toHaveLength(1);

    // 別インスタンス（サーバー再起動）でもキャッシュが効く
    const again = new Interpreter(dir.path, dir.path, runner);
    expect(await again.get(fn(), "ja")).toBe("解釈1");
    expect(await Bun.file(join(dir.path, "review-tools", "interpretations.json")).exists()).toBe(true);
  });

  test("差分が変われば作り直す", async () => {
    const it = new Interpreter(dir.path, dir.path, runner);
    await it.interpret(fn(), "ja");
    expect(await it.interpret(fn("@@ -1 +1 @@\n-a\n+c"), "ja")).toBe("解釈2");
  });

  test("同時の依頼は 1 回にまとめる", async () => {
    const it = new Interpreter(dir.path, dir.path, runner);
    const [a, b] = await Promise.all([it.interpret(fn(), "ja"), it.interpret(fn(), "ja")]);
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
    await expect(it.interpret(fn(), "ja")).rejects.toThrow("boom");
    fail = false;
    expect(await it.interpret(fn(), "ja")).toBe("ok");
  });
});

test("normalizeCache: 古い形は ja に入れ、今の形はそのまま", () => {
  const entry = { text: "x", createdAt: "t" };
  expect(normalizeCache({ a: entry, b: { en: entry } })).toEqual({ a: { ja: entry }, b: { en: entry } });
});
