// サーバーと UI の間でやり取りするデータの型。ここには実装を置かない。

import type { Lang } from "./i18n";

export type EditTool = "Edit" | "MultiEdit" | "Write";

export interface Intent {
  /** 編集の元になったユーザーの指示 */
  prompt: string | null;
  /** 指示から編集までの Claude の発言（古い順。最後が編集の直前） */
  assistantText: string[];
}

export interface IntentRecord extends Intent {
  timestamp: string;
  sessionId: string;
  /** そのセッションの作業ディレクトリ（再開するときに使う）。不明なら null */
  cwd: string | null;
  tool: EditTool;
}

export type ChangeStatus = "added" | "modified" | "deleted";

export interface FunctionChange {
  file: string;
  /** 関数の修飾名。関数の外は "(top-level)"、非対応言語は "(file)" */
  name: string;
  status: ChangeStatus;
  /** エディタで開くときの行（新ファイル側、1 始まり） */
  line: number;
  /** この関数の差分（unified 形式。関数丸ごとのときは変更のない行も " " 付きで含む） */
  diff: string;
  intents: IntentRecord[];
}

export interface Report {
  root: string;
  base: string;
  generatedAt: string;
  functions: FunctionChange[];
}

/** /api/report の応答。キャッシュ済みの解釈を添える */
export interface ApiFunction extends FunctionChange {
  interpretation: string | null;
}

export interface ApiReport extends Omit<Report, "functions"> {
  /** 添えた解釈の言語 */
  lang: Lang;
  functions: ApiFunction[];
}

/** /api/config の応答 */
export interface ApiConfig {
  /** 言語の初期値（--lang かロケール） */
  lang: Lang;
}

export const TOP_LEVEL = "(top-level)";
export const WHOLE_FILE = "(file)";

export type AskMode = "session" | "fresh";

/** /api/ask の依頼 */
export interface AskRequest {
  file: string;
  name: string;
  /** 選んだ行（diff 形式）。空なら関数全体 */
  selection: string;
  question: string;
  mode: AskMode;
  /** 回答の言語 */
  lang: Lang;
}

/** /api/ask の応答（1 行 1 イベントの NDJSON） */
export type AskEvent =
  | { type: "text"; text: string }
  | { type: "tool"; name: string }
  | { type: "error"; error: string }
  | { type: "done" };
