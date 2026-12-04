// 差分の一部について Claude に質問する。
// "session": その変更を書いたセッションの続きとして聞く（当時の文脈を覚えている）
// "fresh":   差分と周りのコードだけを渡して新しく聞く（軽い。意図不明の変更でも使える）

import { join } from "node:path";
import type { Lang } from "../shared/i18n";
import type { AskMode, FunctionChange } from "../shared/types";
import type { StreamOptions } from "./claude";
import { ASK, clipLines } from "./prompts";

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

/** 再開できるセッション（最も新しい編集のもの）。なければ null */
export function resumableSession(fn: FunctionChange): { sessionId: string; cwd: string | null } | null {
  const it = [...fn.intents].reverse().find((i) => i.sessionId);
  return it ? { sessionId: it.sessionId, cwd: it.cwd } : null;
}

export function planAsk(input: AskInput, root: string, lang: Lang): AskPlan {
  const { fn, selection, question, mode } = input;
  const P = ASK[lang];
  const clipDiff = (diff: string) => clipLines(diff, MAX_DIFF_LINES, lang);
  const target = P.target(join(root, fn.file), fn.name);
  const focus = selection.trim()
    ? `${P.selected}:\n\`\`\`diff\n${clipDiff(selection)}\n\`\`\``
    : `${P.functionDiff}:\n\`\`\`diff\n${clipDiff(fn.diff)}\n\`\`\``;

  if (mode === "session") {
    const session = resumableSession(fn);
    if (!session) throw new Error(P.noSession);
    return {
      prompt: P.session(target, focus, question),
      opts: { cwd: session.cwd ?? root, tools: READ_ONLY_TOOLS, resume: session.sessionId },
    };
  }

  const latest = fn.intents.at(-1);
  const context = latest
    ? [
        latest.prompt ? `${P.originalPrompt}: ${latest.prompt}` : null,
        latest.assistantText.at(-1) ? `${P.lastSaid}: ${latest.assistantText.at(-1)}` : null,
      ]
        .filter(Boolean)
        .join("\n")
    : P.noHistory;

  return {
    prompt: P.fresh({
      target,
      status: fn.status,
      diff: clipDiff(fn.diff),
      selection: selection.trim() ? clipDiff(selection) : "",
      context,
      question,
    }),
    opts: { cwd: root, tools: READ_ONLY_TOOLS },
  };
}
