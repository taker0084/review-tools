import { describe, expect, test } from "bun:test";
import { planAsk, READ_ONLY_TOOLS, resumableSession } from "../src/core/ask";
import type { FunctionChange, IntentRecord } from "../src/shared/types";

const intent = (sessionId: string, cwd: string | null, ts: string): IntentRecord => ({
  prompt: "数量チェックを入れて",
  assistantText: ["0 以下を弾きます"],
  timestamp: ts,
  sessionId,
  cwd,
  tool: "Edit",
});

const fn = (intents: IntentRecord[]): FunctionChange => ({
  file: "src/cart.py",
  name: "Cart.add",
  status: "modified",
  line: 3,
  diff: "@@ -1 +1 @@\n def add():\n+    check()",
  intents,
});

describe("resumableSession", () => {
  test("最も新しい編集のセッション", () => {
    expect(resumableSession(fn([intent("old", "/a", "1"), intent("new", "/b", "2")]))).toEqual({ sessionId: "new", cwd: "/b" });
  });
  test("編集記録がなければ null", () => {
    expect(resumableSession(fn([]))).toBeNull();
  });
});

describe("planAsk", () => {
  test("session: 当時のセッションを、そのセッションの作業ディレクトリで再開する（読み取り専用）", () => {
    const plan = planAsk({ fn: fn([intent("s1", "/work", "1")]), selection: "+    check()", question: "なぜ？", mode: "session" }, "/repo", "ja");
    expect(plan.opts).toEqual({ cwd: "/work", tools: READ_ONLY_TOOLS, resume: "s1" });
    expect(plan.prompt).toContain("/repo/src/cart.py の `Cart.add`");
    expect(plan.prompt).toContain("該当箇所:\n```diff\n+    check()\n```");
    expect(plan.prompt).toContain("質問: なぜ？");
    expect(plan.prompt).toContain("ファイルは編集せず");
  });

  test("session: 作業ディレクトリが不明ならリポジトリで再開する", () => {
    expect(planAsk({ fn: fn([intent("s1", null, "1")]), selection: "", question: "q", mode: "session" }, "/repo", "ja").opts.cwd).toBe("/repo");
  });

  test("session: 行を選んでいなければ関数全体の差分を見せる", () => {
    const plan = planAsk({ fn: fn([intent("s1", "/w", "1")]), selection: "  ", question: "q", mode: "session" }, "/repo", "ja");
    expect(plan.prompt).toContain("この関数の差分:");
  });

  test("session: セッションがなければエラー", () => {
    expect(() => planAsk({ fn: fn([]), selection: "", question: "q", mode: "session" }, "/repo", "ja")).toThrow("fresh");
  });

  test("fresh: 再開せず、差分と当時の記録をプロンプトに入れてリポジトリで聞く", () => {
    const plan = planAsk({ fn: fn([intent("s1", "/w", "1")]), selection: "+    check()", question: "q", mode: "fresh" }, "/repo", "ja");
    expect(plan.opts).toEqual({ cwd: "/repo", tools: READ_ONLY_TOOLS });
    expect(plan.prompt).toContain("def add():");
    expect(plan.prompt).toContain("特に聞きたい箇所:");
    expect(plan.prompt).toContain("元になった指示: 数量チェックを入れて");
    expect(plan.prompt).toContain("編集の直前の Claude の発言: 0 以下を弾きます");
  });

  test("fresh: 記録がない変更でも聞ける", () => {
    const plan = planAsk({ fn: fn([]), selection: "", question: "q", mode: "fresh" }, "/repo", "ja");
    expect(plan.prompt).toContain("記録はありません");
    expect(plan.prompt).not.toContain("特に聞きたい箇所");
  });

  test("英語では英語で答えるよう頼む（session / fresh）", () => {
    const session = planAsk({ fn: fn([intent("s1", "/w", "1")]), selection: "+    check()", question: "why?", mode: "session" }, "/repo", "en");
    expect(session.prompt).toContain("`Cart.add` in /repo/src/cart.py");
    expect(session.prompt).toContain("The lines in question:\n```diff\n+    check()\n```");
    expect(session.prompt).toContain("Answer concisely in English.");
    expect(session.prompt).not.toContain("日本語");

    const fresh = planAsk({ fn: fn([intent("s1", "/w", "1")]), selection: "+    check()", question: "why?", mode: "fresh" }, "/repo", "en");
    expect(fresh.prompt).toContain("The lines they are asking about:");
    expect(fresh.prompt).toContain("Original instruction: 数量チェックを入れて");
    expect(fresh.prompt).toContain("Answer concisely in English.");
  });

  test("英語: セッションがなければ英語のエラー", () => {
    expect(() => planAsk({ fn: fn([]), selection: "", question: "q", mode: "session" }, "/repo", "en")).toThrow("fresh mode");
  });
});
