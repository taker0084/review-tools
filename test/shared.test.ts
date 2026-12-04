import { describe, expect, test } from "bun:test";
import { fold, isSelected, parseDiff, selectionText, updateSelection, type Row } from "../src/shared/diffView";
import { dedupeIntents, fingerprint, nextIndex } from "../src/shared/review";
import type { IntentRecord } from "../src/shared/types";

describe("parseDiff", () => {
  test("行番号を振る。関数丸ごとの差分では見出しを出さない", () => {
    const rows = parseDiff(["@@ -10 +20 @@", " a", "-b", "+B", " c"].join("\n"));
    expect(rows).toEqual([
      { kind: "ctx", idx: 0, old: 10, new: 20, text: "a" },
      { kind: "del", idx: 1, old: 11, text: "b" },
      { kind: "add", idx: 2, new: 21, text: "B" },
      { kind: "ctx", idx: 3, old: 12, new: 22, text: "c" },
    ]);
  });

  test("-U0 のハンクだけの差分では見出しを出す", () => {
    const rows = parseDiff(["@@ -1 +1 @@", "+x", "@@ -5 +6 @@", "-y"].join("\n"));
    expect(rows.map((r) => r.kind)).toEqual(["hunk", "add", "hunk", "del"]);
  });
});

describe("fold", () => {
  const ctx = (n: number): Row[] => Array.from({ length: n }, (_, i) => ({ kind: "ctx", idx: i, old: i, new: i, text: `c${i}` }));
  const add: Row = { kind: "add", idx: 99, new: 0, text: "x" };
  const kinds = (rows: Row[]) => rows.map((r) => (r.kind === "fold" ? `fold(${r.hidden.length})` : r.kind));

  test("変更の前後 3 行と、関数の先頭・末尾 1 行を残して折りたたむ", () => {
    const rows = [...ctx(10), add, ...ctx(10)];
    expect(kinds(fold(rows))).toEqual([
      "ctx", "fold(6)", "ctx", "ctx", "ctx",
      "add",
      "ctx", "ctx", "ctx", "fold(6)", "ctx",
    ]);
  });

  test("短い連続は折りたたまない", () => {
    expect(kinds(fold([...ctx(4), add, ...ctx(4)]))).toEqual(["ctx", "ctx", "ctx", "ctx", "add", "ctx", "ctx", "ctx", "ctx"]);
  });
});

describe("行の選択", () => {
  test("クリックで 1 行、Shift+クリックで範囲、同じ行をもう一度で解除", () => {
    const one = updateSelection(null, 2, false);
    expect(one).toEqual({ anchor: 2, head: 2 });
    const range = updateSelection(one, 5, true);
    expect([1, 2, 5, 6].map((i) => isSelected(range, i))).toEqual([false, true, true, false]);
    // 上方向への範囲も扱える
    expect(isSelected(updateSelection(one, 0, true), 1)).toBe(true);
    expect(updateSelection(one, 2, false)).toBeNull();
  });

  test("選んだ行を diff 形式にし、行番号の範囲を示す", () => {
    const rows = parseDiff(["@@ -10 +20 @@", " a", "-b", "+B", " c"].join("\n"));
    // 行番号は新ファイル側で示す（削除行の旧番号と混ぜない）
    expect(selectionText(rows, { anchor: 1, head: 3 }, "ja")).toEqual({ text: "-b\n+B\n c", label: "21〜22 行目" });
    expect(selectionText(rows, { anchor: 2, head: 2 }, "ja")).toEqual({ text: "+B", label: "21 行目" });
    // 削除行だけなら旧ファイル側
    expect(selectionText(rows, { anchor: 1, head: 1 }, "ja")).toEqual({ text: "-b", label: "旧 11 行目" });
    expect(selectionText(rows, null, "ja")).toEqual({ text: "", label: "" });
    expect(selectionText(rows, { anchor: 1, head: 3 }, "en").label).toBe("Lines 21–22");
    expect(selectionText(rows, { anchor: 1, head: 1 }, "en").label).toBe("old line 11");
  });
});

describe("fingerprint", () => {
  test("差分が変われば変わる", () => {
    const f = { file: "a.ts", name: "f", diff: "+x" };
    expect(fingerprint(f)).toBe(fingerprint({ ...f }));
    expect(fingerprint(f)).not.toBe(fingerprint({ ...f, diff: "+y" }));
  });
});

describe("nextIndex", () => {
  const items = ["a", "b", "c", "d"];
  test("端で一周する", () => {
    expect(nextIndex(items, 3, 1)).toBe(0);
    expect(nextIndex(items, 0, -1)).toBe(3);
  });
  test("未選択（-1）から進むと先頭", () => {
    expect(nextIndex(items, -1, 1)).toBe(0);
  });
  test("skip する要素を飛ばし、全部飛ばすなら -1", () => {
    expect(nextIndex(items, 0, 1, (x) => x === "b" || x === "c")).toBe(3);
    expect(nextIndex(items, 0, 1, () => true)).toBe(-1);
  });
  test("空なら -1", () => {
    expect(nextIndex([], -1, 1)).toBe(-1);
  });
});

test("dedupeIntents は同じ指示・発言をまとめ、新しい順に並べる", () => {
  const it = (prompt: string, ts: string): IntentRecord => ({ prompt, assistantText: ["x"], timestamp: ts, sessionId: "s", cwd: null, tool: "Edit" });
  const out = dedupeIntents([it("A", "1"), it("B", "2"), it("A", "3")]);
  expect(out.map((o) => [o.prompt, o.count, o.timestamp])).toEqual([
    ["A", 2, "3"],
    ["B", 1, "2"],
  ]);
});
