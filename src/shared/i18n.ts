// 表示言語と UI の文言。サーバーと UI の両方から使う（実装は純粋関数と定数だけ）。

/** 対応している言語。足すときはここに書き、型エラーが出る辞書（MESSAGES・LOCALE・prompts.ts）を埋める */
export const LANGS = ["en", "ja"] as const;

export type Lang = (typeof LANGS)[number];

export const isLang = (s: unknown): s is Lang => LANGS.includes(s as Lang);

/** ロケールの環境変数（LC_ALL → LC_MESSAGES → LANG の順）から決める。対応していない言語なら英語 */
export function detectLang(env: Record<string, string | undefined>): Lang {
  const code = (env.LC_ALL || env.LC_MESSAGES || env.LANG || "").toLowerCase().split(/[_.@-]/)[0];
  return isLang(code) ? code : "en";
}

/** --lang の値（省略なら環境変数から判定）。対応していない値は例外 */
export function parseLangFlag(value: string | undefined, env: Record<string, string | undefined>): Lang {
  if (value === undefined) return detectLang(env);
  if (!isLang(value)) throw new Error(`--lang must be one of ${LANGS.join(", ")} (got "${value}")`);
  return value;
}

/** 日時の表示に使うロケール */
export const LOCALE: Record<Lang, string> = { en: "en-US", ja: "ja-JP" };

export interface Messages {
  reviewedCount: (done: number, total: number) => string;
  hideReviewed: string;
  updatedAt: (time: string) => string;
  keysHelp: string;
  loading: string;
  allReviewed: string;
  noChanges: string;
  openInZed: string;
  reviewed: string;
  markReviewed: string;
  noIntent: string;
  noIntentTitle: string;
  noIntentDetail: string;
  earlierMessages: (n: number) => string;
  promptLabel: string;
  interpretationLabel: string;
  generateInterpretation: string;
  generating: string;
  retry: string;
  askLabel: string;
  modeSession: string;
  modeFresh: string;
  runningTool: (name: string) => string;
  stop: string;
  stopped: string;
  selectedLines: string;
  clearSelection: string;
  selectHint: string;
  questionPlaceholder: string;
  send: string;
  unchangedLines: (n: number) => string;
  /** 選んだ行の範囲。old は旧ファイル側の行番号のとき */
  lineRange: (min: number, max: number, old: boolean) => string;
}

export const MESSAGES: Record<Lang, Messages> = {
  en: {
    reviewedCount: (done, total) => `Reviewed ${done} / ${total}`,
    hideReviewed: "Hide reviewed",
    updatedAt: (time) => `Updated ${time}`,
    keysHelp: "j/k move · n next unreviewed · x reviewed · o open in Zed · a ask · r reload",
    loading: "Loading…",
    allReviewed: "Everything is reviewed",
    noChanges: "No changes",
    openInZed: "Open in Zed",
    reviewed: "✓ Reviewed",
    markReviewed: "Mark reviewed",
    noIntent: "Intent unknown",
    noIntentTitle: "No intent found",
    noIntentDetail: "This change was made outside Claude Code's Edit / Write, or was rewritten again afterwards.",
    earlierMessages: (n) => `${n} earlier message${n === 1 ? "" : "s"}`,
    promptLabel: "Prompt",
    interpretationLabel: "Claude's interpretation",
    generateInterpretation: "Generate interpretation",
    generating: "Generating…",
    retry: "Retry",
    askLabel: "Ask Claude",
    modeSession: "In original session",
    modeFresh: "Diff only",
    runningTool: (name) => ` (running ${name})`,
    stop: "Stop",
    stopped: "(stopped)",
    selectedLines: "Selected:",
    clearSelection: "Clear",
    selectHint: "Click diff lines (Shift+click for a range) to ask about them",
    questionPlaceholder: "e.g. Why return early here?",
    send: "Send",
    unchangedLines: (n) => `⋯ ${n} unchanged line${n === 1 ? "" : "s"}`,
    lineRange: (min, max, old) => {
      const where = min === max ? `line ${min}` : `lines ${min}–${max}`;
      return old ? `old ${where}` : where.charAt(0).toUpperCase() + where.slice(1);
    },
  },
  ja: {
    reviewedCount: (done, total) => `確認済み ${done} / ${total}`,
    hideReviewed: "確認済みを隠す",
    updatedAt: (time) => `更新 ${time}`,
    keysHelp: "j/k 移動 · n 次の未確認 · x 確認済み · o Zedで開く · a 質問 · r 再読込",
    loading: "読み込み中…",
    allReviewed: "すべて確認済みです",
    noChanges: "差分はありません",
    openInZed: "Zedで開く",
    reviewed: "✓ 確認済み",
    markReviewed: "確認済みにする",
    noIntent: "意図不明",
    noIntentTitle: "意図が見つかりません",
    noIntentDetail: "Claude Code の Edit / Write 以外で書き換えた変更か、その後さらに書き換えられた箇所です。",
    earlierMessages: (n) => `それ以前の発言 ${n} 件`,
    promptLabel: "指示",
    interpretationLabel: "Claude の解釈",
    generateInterpretation: "解釈を生成",
    generating: "生成中…",
    retry: "再試行",
    askLabel: "Claude に聞く",
    modeSession: "当時の文脈で",
    modeFresh: "差分だけで",
    runningTool: (name) => ` （${name} を実行中）`,
    stop: "中止",
    stopped: "（中止しました）",
    selectedLines: "選んだ行:",
    clearSelection: "解除",
    selectHint: "差分の行をクリック（Shift+クリックで範囲）すると、その行について聞けます",
    questionPlaceholder: "例: なぜここで early return している？",
    send: "送信",
    unchangedLines: (n) => `⋯ 変更のない ${n} 行`,
    lineRange: (min, max, old) => `${old ? "旧 " : ""}${min === max ? `${min} 行目` : `${min}〜${max} 行目`}`,
  },
};
