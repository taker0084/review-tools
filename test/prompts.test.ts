// プロンプトの全文を固定する。日本語は英語対応より前（PROMPT_VERSION 2）の文面そのもの。
// 文面を変えたら、ここを更新し、Interpreter.PROMPT_VERSION を上げる（古いキャッシュを使わないため）。

import { expect, test } from "bun:test";
import { planAsk } from "../src/core/ask";
import { buildPrompt } from "../src/core/interpret";
import type { FunctionChange, IntentRecord } from "../src/shared/types";

const intent: IntentRecord = {"prompt":"数量チェックを入れて","assistantText":["まず読みます","0 以下を弾きます"],"timestamp":"2026-12-01T00:00:00Z","sessionId":"s1","cwd":"/work","tool":"Edit"};
const fn: FunctionChange = { file: "src/cart.py", name: "Cart.add", status: "modified", line: 3, diff: "@@ -3 +3 @@\n def add():\n-    pass\n+    check()", intents: [intent] };
const ask = (mode: "session" | "fresh") => ({ fn, selection: "+    check()", question: "なぜ？", mode });

const EXPECTED = {
  interpretJa: `あなたはコードレビューの補助です。以下は src/cart.py の \`Cart.add\` に対する変更（状態: modified）と、その変更を書いたときの Claude Code のやり取りの抜粋です。

この変更を、レビューする人向けに日本語で説明してください。
- 1 文目: この変更が何をしているか（コードの振る舞いとして）
- 2 文目: なぜそうしたか。やり取り（特に「編集の直前の Claude の発言」）から読み取れる場合だけ書き、読み取れなければ 2 文目は書かない
- 合計 120 字程度まで。前置き・見出し・箇条書き・やり取りそのものへの言及（「やり取りには〜」など）は不要

## 差分
\`\`\`diff
@@ -3 +3 @@
 def add():
-    pass
+    check()
\`\`\`

## やり取り
### 編集 1
編集の直前の Claude の発言（最も重要）: 0 以下を弾きます
それ以前の Claude の発言: まず読みます
元になったユーザーの指示: 数量チェックを入れて
`,
  askSessionJa: `（これはコードレビューツールからの質問です。このセッションであなたが行った変更について、レビューしている人が質問しています。ファイルは編集せず、回答だけしてください。）

対象: /repo/src/cart.py の \`Cart.add\`
該当箇所:
\`\`\`diff
+    check()
\`\`\`

質問: なぜ？

日本語で、簡潔に答えてください。`,
  askFreshJa: `あなたはコードレビューの補助です。レビューしている人が、次の変更について質問しています。必要なら作業ディレクトリ内のファイルを読んで構いませんが、編集はしないでください。

対象: /repo/src/cart.py の \`Cart.add\`（状態: modified）
この関数の差分:
\`\`\`diff
@@ -3 +3 @@
 def add():
-    pass
+    check()
\`\`\`

特に聞きたい箇所:
\`\`\`diff
+    check()
\`\`\`

変更を書いたときの記録:
元になった指示: 数量チェックを入れて
編集の直前の Claude の発言: 0 以下を弾きます

質問: なぜ？

日本語で、簡潔に答えてください。`,
  interpretEn: `You are assisting a code reviewer. Below is a change to \`Cart.add\` in src/cart.py (status: modified) and excerpts of the Claude Code conversation in which it was written.

Explain this change to the reviewer in English.
- Sentence 1: what the change does (as code behavior)
- Sentence 2: why it was done. Write it only if the conversation (especially "What Claude said right before the edit") makes the reason clear; otherwise omit sentence 2
- About 40 words at most. No preamble, headings, bullet points, or references to the conversation itself ("the conversation says…")

## Diff
\`\`\`diff
@@ -3 +3 @@
 def add():
-    pass
+    check()
\`\`\`

## Conversation
### Edit 1
What Claude said right before the edit (most important): 0 以下を弾きます
What Claude said earlier: まず読みます
The user's original instruction: 数量チェックを入れて
`,
  askSessionEn: `(This question comes from a code review tool. A reviewer is asking about a change you made in this session. Do not edit any files; just answer.)

Target: \`Cart.add\` in /repo/src/cart.py
The lines in question:
\`\`\`diff
+    check()
\`\`\`

Question: なぜ？

Answer concisely in English.`,
  askFreshEn: `You are assisting a code reviewer, who is asking about the following change. You may read files in the working directory if needed, but do not edit anything.

Target: \`Cart.add\` in /repo/src/cart.py (status: modified)
The diff of this function:
\`\`\`diff
@@ -3 +3 @@
 def add():
-    pass
+    check()
\`\`\`

The lines they are asking about:
\`\`\`diff
+    check()
\`\`\`

Record from when the change was written:
Original instruction: 数量チェックを入れて
What Claude said right before the edit: 0 以下を弾きます

Question: なぜ？

Answer concisely in English.`,
};

test("解釈のプロンプト（日本語）", () => expect(buildPrompt(fn, "ja")).toBe(EXPECTED.interpretJa));
test("質問のプロンプト・当時の文脈で（日本語）", () => expect(planAsk(ask("session"), "/repo", "ja").prompt).toBe(EXPECTED.askSessionJa));
test("質問のプロンプト・差分だけで（日本語）", () => expect(planAsk(ask("fresh"), "/repo", "ja").prompt).toBe(EXPECTED.askFreshJa));
test("解釈のプロンプト（英語）", () => expect(buildPrompt(fn, "en")).toBe(EXPECTED.interpretEn));
test("質問のプロンプト・当時の文脈で（英語）", () => expect(planAsk(ask("session"), "/repo", "en").prompt).toBe(EXPECTED.askSessionEn));
test("質問のプロンプト・差分だけで（英語）", () => expect(planAsk(ask("fresh"), "/repo", "en").prompt).toBe(EXPECTED.askFreshEn));
