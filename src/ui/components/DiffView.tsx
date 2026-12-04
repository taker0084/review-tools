import { useEffect, useState } from "react";
import { isSelected, type LineRow, type Row, type Selection } from "../../shared/diffView";
import { useMessages } from "../i18n";

interface Props {
  /** parseDiff → fold 済みの行 */
  rows: Row[];
  selection: Selection | null;
  /** 行のクリック（shift で範囲選択） */
  onLineClick: (idx: number, shift: boolean) => void;
}

export function DiffView({ rows, selection, onLineClick }: Props) {
  const m = useMessages();
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  useEffect(() => setExpanded(new Set()), [rows]);

  const line = (r: LineRow) => (
    <tr
      key={`l${r.idx}`}
      className={`${r.kind} ${isSelected(selection, r.idx) ? "picked" : ""}`}
      onClick={(e) => {
        // テキストをドラッグで選んでいるときは行の選択にしない
        if (window.getSelection()?.toString()) return;
        onLineClick(r.idx, e.shiftKey);
      }}
    >
      <td className="ln">{r.old ?? ""}</td>
      <td className="ln">{r.new ?? ""}</td>
      <td className="sign">{r.kind === "add" ? "+" : r.kind === "del" ? "−" : ""}</td>
      <td className="code">{r.text || " "}</td>
    </tr>
  );

  return (
    <table className="diff">
      <tbody>
        {rows.map((r, i) => {
          if (r.kind === "hunk")
            return (
              <tr key={`h${i}`} className="hunk">
                <td colSpan={4}>{r.text}</td>
              </tr>
            );
          if (r.kind === "fold") {
            if (expanded.has(r.id)) return r.hidden.map(line);
            return (
              <tr key={`f${r.id}`} className="fold" onClick={() => setExpanded((s) => new Set(s).add(r.id))}>
                <td colSpan={4}>{m.unchangedLines(r.hidden.length)}</td>
              </tr>
            );
          }
          return line(r);
        })}
      </tbody>
    </table>
  );
}
