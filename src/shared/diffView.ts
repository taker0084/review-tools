// 差分文字列を表示用の行に変換する（UI から使う純粋関数）。

/** idx は差分の中の行の通し番号（選択に使う。折りたたんでも変わらない） */
export type LineRow = { kind: "add" | "del" | "ctx"; idx: number; old?: number; new?: number; text: string };
export type Row = LineRow | { kind: "hunk"; text: string } | { kind: "fold"; id: number; hidden: LineRow[] };

/** 変更のない行がこれより長く続いたら、前後 CONTEXT 行だけ残して折りたたむ */
export const CONTEXT = 3;

export function parseDiff(diff: string): Row[] {
  const rows: Row[] = [];
  // 関数丸ごとの差分（変更のない行を含む）は見出し不要。-U0 のハンクだけ位置を示す
  const showHunks = !diff.split("\n").some((l) => l.startsWith(" "));
  let o = 0;
  let n = 0;
  let idx = 0;
  for (const line of diff.split("\n")) {
    const m = /^@@ -(\d+) \+(\d+) @@/.exec(line);
    if (m) {
      o = Number(m[1]);
      n = Number(m[2]);
      if (showHunks) rows.push({ kind: "hunk", text: line });
    } else if (line.startsWith("-")) rows.push({ kind: "del", idx: idx++, old: o++, text: line.slice(1) });
    else if (line.startsWith("+")) rows.push({ kind: "add", idx: idx++, new: n++, text: line.slice(1) });
    else if (line.startsWith(" ")) rows.push({ kind: "ctx", idx: idx++, old: o++, new: n++, text: line.slice(1) });
  }
  return rows;
}

/** 変更のない行の長い連続を fold 行にまとめる。関数の先頭（シグネチャ）と末尾は常に残す */
export function fold(rows: Row[], context = CONTEXT): Row[] {
  const out: Row[] = [];
  let run: LineRow[] = [];
  let id = 0;
  const flush = (atStart: boolean, atEnd: boolean) => {
    const head = atStart ? 1 : context;
    const tail = atEnd ? 1 : context;
    if (run.length > head + tail + 2) {
      out.push(...run.slice(0, head), { kind: "fold", id: id++, hidden: run.slice(head, run.length - tail) });
      out.push(...run.slice(run.length - tail));
    } else out.push(...run);
    run = [];
  };
  for (const r of rows) {
    if (r.kind === "ctx") run.push(r);
    else {
      flush(out.length === 0, false);
      out.push(r);
    }
  }
  flush(out.length === 0, true);
  return out;
}

export type Selection = { anchor: number; head: number };

/** クリックで選択を更新する。shift なら範囲を広げ、同じ 1 行をもう一度押すと解除 */
export function updateSelection(current: Selection | null, idx: number, shift: boolean): Selection | null {
  if (shift && current) return { anchor: current.anchor, head: idx };
  if (current && current.anchor === idx && current.head === idx) return null;
  return { anchor: idx, head: idx };
}

export function isSelected(sel: Selection | null, idx: number): boolean {
  return !!sel && idx >= Math.min(sel.anchor, sel.head) && idx <= Math.max(sel.anchor, sel.head);
}

/** 選んだ行を diff 形式のテキストにする（Claude に渡す）。行番号の範囲も返す */
export function selectionText(rows: Row[], sel: Selection | null): { text: string; label: string } {
  if (!sel) return { text: "", label: "" };
  const lines = rows.filter((r): r is LineRow => r.kind !== "hunk" && r.kind !== "fold" && isSelected(sel, r.idx));
  const sign = { add: "+", del: "-", ctx: " " } as const;
  // 新ファイル側の行番号で示す。削除行だけを選んだときは旧ファイル側
  const newNums = lines.map((r) => r.new).filter((x): x is number => x !== undefined);
  const nums = newNums.length > 0 ? newNums : lines.map((r) => r.old).filter((x): x is number => x !== undefined);
  const prefix = newNums.length > 0 ? "" : "旧 ";
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  const label = nums.length === 0 ? "" : min === max ? `${prefix}${min} 行目` : `${prefix}${min}〜${max} 行目`;
  return { text: lines.map((r) => sign[r.kind] + r.text).join("\n"), label };
}
