// Claude に渡すプロンプトの文面（言語ごと）。組み立ての手順は interpret.ts / ask.ts に置く。

import type { Lang } from "../shared/i18n";
import type { FunctionChange } from "../shared/types";

export const ELLIPSIS: Record<Lang, { clip: string; rest: (n: number) => string }> = {
  en: { clip: "… (truncated)", rest: (n) => `… (${n} more lines omitted)` },
  ja: { clip: "…（省略）", rest: (n) => `…（残り ${n} 行省略）` },
};

/** 先頭 max 行に切り詰め、省略した行数を末尾に添える */
export function clipLines(text: string, max: number, lang: Lang): string {
  const lines = text.split("\n");
  return lines.length > max ? [...lines.slice(0, max), ELLIPSIS[lang].rest(lines.length - max)].join("\n") : text;
}

/** 関数ごとの解釈（interpret.ts） */
export const INTERPRET: Record<
  Lang,
  {
    edit: (n: number) => string;
    lastSaid: string;
    earlierSaid: string;
    userPrompt: string;
    noHistory: string;
    body: (f: FunctionChange, diff: string, history: string) => string;
  }
> = {
  en: {
    edit: (n) => `### Edit ${n}`,
    lastSaid: "What Claude said right before the edit (most important)",
    earlierSaid: "What Claude said earlier",
    userPrompt: "The user's original instruction",
    noHistory: "(none: no Claude Code edit record was found for this change)",
    body: (f, diff, history) => `You are assisting a code reviewer. Below is a change to \`${f.name}\` in ${f.file} (status: ${f.status}) and excerpts of the Claude Code conversation in which it was written.

Explain this change to the reviewer in English.
- Sentence 1: what the change does (as code behavior)
- Sentence 2: why it was done. Write it only if the conversation (especially "What Claude said right before the edit") makes the reason clear; otherwise omit sentence 2
- About 40 words at most. No preamble, headings, bullet points, or references to the conversation itself ("the conversation says…")

## Diff
\`\`\`diff
${diff}
\`\`\`

## Conversation
${history}
`,
  },
  ja: {
    edit: (n) => `### 編集 ${n}`,
    lastSaid: "編集の直前の Claude の発言（最も重要）",
    earlierSaid: "それ以前の Claude の発言",
    userPrompt: "元になったユーザーの指示",
    noHistory: "（なし: Claude Code の編集記録が見つからない変更）",
    body: (f, diff, history) => `あなたはコードレビューの補助です。以下は ${f.file} の \`${f.name}\` に対する変更（状態: ${f.status}）と、その変更を書いたときの Claude Code のやり取りの抜粋です。

この変更を、レビューする人向けに日本語で説明してください。
- 1 文目: この変更が何をしているか（コードの振る舞いとして）
- 2 文目: なぜそうしたか。やり取り（特に「編集の直前の Claude の発言」）から読み取れる場合だけ書き、読み取れなければ 2 文目は書かない
- 合計 120 字程度まで。前置き・見出し・箇条書き・やり取りそのものへの言及（「やり取りには〜」など）は不要

## 差分
\`\`\`diff
${diff}
\`\`\`

## やり取り
${history}
`,
  },
};

/** 差分についての質問（ask.ts） */
export const ASK: Record<
  Lang,
  {
    target: (absPath: string, name: string) => string;
    selected: string;
    functionDiff: string;
    noSession: string;
    originalPrompt: string;
    lastSaid: string;
    noHistory: string;
    session: (target: string, focus: string, question: string) => string;
    fresh: (p: { target: string; status: string; diff: string; selection: string; context: string; question: string }) => string;
  }
> = {
  en: {
    target: (absPath, name) => `\`${name}\` in ${absPath}`,
    selected: "The lines in question",
    functionDiff: "The diff of this function",
    noSession: "The session that wrote this change was not found (ask in fresh mode instead)",
    originalPrompt: "Original instruction",
    lastSaid: "What Claude said right before the edit",
    noHistory: "(no record of when this change was written)",
    session: (target, focus, question) => `(This question comes from a code review tool. A reviewer is asking about a change you made in this session. Do not edit any files; just answer.)

Target: ${target}
${focus}

Question: ${question}

Answer concisely in English.`,
    fresh: ({ target, status, diff, selection, context, question }) => `You are assisting a code reviewer, who is asking about the following change. You may read files in the working directory if needed, but do not edit anything.

Target: ${target} (status: ${status})
The diff of this function:
\`\`\`diff
${diff}
\`\`\`
${selection ? `\nThe lines they are asking about:\n\`\`\`diff\n${selection}\n\`\`\`\n` : ""}
Record from when the change was written:
${context}

Question: ${question}

Answer concisely in English.`,
  },
  ja: {
    target: (absPath, name) => `${absPath} の \`${name}\``,
    selected: "該当箇所",
    functionDiff: "この関数の差分",
    noSession: "この変更を書いたセッションが見つかりません（fresh で聞いてください）",
    originalPrompt: "元になった指示",
    lastSaid: "編集の直前の Claude の発言",
    noHistory: "（この変更を書いたときの記録はありません）",
    session: (target, focus, question) => `（これはコードレビューツールからの質問です。このセッションであなたが行った変更について、レビューしている人が質問しています。ファイルは編集せず、回答だけしてください。）

対象: ${target}
${focus}

質問: ${question}

日本語で、簡潔に答えてください。`,
    fresh: ({ target, status, diff, selection, context, question }) => `あなたはコードレビューの補助です。レビューしている人が、次の変更について質問しています。必要なら作業ディレクトリ内のファイルを読んで構いませんが、編集はしないでください。

対象: ${target}（状態: ${status}）
この関数の差分:
\`\`\`diff
${diff}
\`\`\`
${selection ? `\n特に聞きたい箇所:\n\`\`\`diff\n${selection}\n\`\`\`\n` : ""}
変更を書いたときの記録:
${context}

質問: ${question}

日本語で、簡潔に答えてください。`,
  },
};
