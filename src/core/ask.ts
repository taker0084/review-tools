// 差分の一部について Claude に質問する。
// "session": その変更を書いたセッションの続きとして聞く（当時の文脈を覚えている）
// "fresh":   差分と周りのコードだけを渡して新しく聞く（軽い。意図不明の変更でも使える）

import { join } from "node:path";
import type { AskMode, FunctionChange } from "../shared/types";
import type { StreamOptions } from "./claude";

export interface AskInput {
  fn: FunctionChange;
  /** 選んだ行（diff 形式、空なら関数全体について聞く） */
  selection: string;
  question: string;
  mode: AskMode;
}

export interface AskPlan {
  prompt: string;
  opts: Omit<StreamOptions, "signal" | "bin">;
}

/** 読み取りだけ許す（質問しただけでファイルが書き換わらないように） */
export const READ_ONLY_TOOLS = ["Read", "Grep", "Glob"];

const MAX_DIFF_LINES = 300;

function clipDiff(diff: string): string {
  const lines = diff.split("\n");
  return lines.length > MAX_DIFF_LINES
    ? [...lines.slice(0, MAX_DIFF_LINES), `…（残り ${lines.length - MAX_DIFF_LINES} 行省略）`].join("\n")
    : diff;
}

/** 再開できるセッション（最も新しい編集のもの）。なければ null */
export function resumableSession(fn: FunctionChange): { sessionId: string; cwd: string | null } | null {
  const it = [...fn.intents].reverse().find((i) => i.sessionId);
  return it ? { sessionId: it.sessionId, cwd: it.cwd } : null;
}

export function planAsk(input: AskInput, root: string): AskPlan {
  const { fn, selection, question, mode } = input;
  const target = `${join(root, fn.file)} の \`${fn.name}\``;
  const focus = selection.trim()
    ? `該当箇所:\n\`\`\`diff\n${clipDiff(selection)}\n\`\`\``
    : `この関数の差分:\n\`\`\`diff\n${clipDiff(fn.diff)}\n\`\`\``;

  if (mode === "session") {
    const session = resumableSession(fn);
    if (!session) throw new Error("この変更を書いたセッションが見つかりません（fresh で聞いてください）");
    return {
      prompt: `（これはコードレビューツールからの質問です。このセッションであなたが行った変更について、レビューしている人が質問しています。ファイルは編集せず、回答だけしてください。）

対象: ${target}
${focus}

質問: ${question}

日本語で、簡潔に答えてください。`,
      opts: { cwd: session.cwd ?? root, tools: READ_ONLY_TOOLS, resume: session.sessionId },
    };
  }

  const latest = fn.intents.at(-1);
  const context = latest
    ? [
        latest.prompt ? `元になった指示: ${latest.prompt}` : null,
        latest.assistantText.at(-1) ? `編集の直前の Claude の発言: ${latest.assistantText.at(-1)}` : null,
      ]
        .filter(Boolean)
        .join("\n")
    : "（この変更を書いたときの記録はありません）";

  return {
    prompt: `あなたはコードレビューの補助です。レビューしている人が、次の変更について質問しています。必要なら作業ディレクトリ内のファイルを読んで構いませんが、編集はしないでください。

対象: ${target}（状態: ${fn.status}）
この関数の差分:
\`\`\`diff
${clipDiff(fn.diff)}
\`\`\`
${selection.trim() ? `\n特に聞きたい箇所:\n\`\`\`diff\n${clipDiff(selection)}\n\`\`\`\n` : ""}
変更を書いたときの記録:
${context}

質問: ${question}

日本語で、簡潔に答えてください。`,
    opts: { cwd: root, tools: READ_ONLY_TOOLS },
  };
}
