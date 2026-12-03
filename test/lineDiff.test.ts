import { describe, expect, test } from "bun:test";
import { changedOffsets, functionDiff, linesOf, startLines, touches } from "../src/core/lineDiff";

describe("startLines", () => {
  test("すべての出現位置の開始行を返す", () => {
    expect(startLines("a\nfoo\nb\nfoo\n", "foo")).toEqual([2, 4]);
  });

  test("複数行のテキストも探せる", () => {
    expect(startLines("x\nfoo\nbar\ny", "foo\nbar")).toEqual([2]);
  });

  test("短すぎるテキストは照合しない（誤一致防止）", () => {
    expect(startLines("}\n}\n", "}")).toEqual([]);
    expect(startLines("  \n", "  ")).toEqual([]);
  });
});

describe("changedOffsets", () => {
  test("挿入位置の目印（置換前後に共通する行）は除く", () => {
    const old = "function anchor() {\n";
    const neu = "function added() {}\n\nfunction anchor() {\n";
    expect(changedOffsets(old, neu)).toEqual({ added: [0, 1], removed: [] });
  });

  test("行の書き換えは削除と追加の両方になる", () => {
    expect(changedOffsets("a\nb\nc\n", "a\nB\nc\n")).toEqual({ added: [1], removed: [1] });
  });

  test("削除だけの編集", () => {
    expect(changedOffsets("a\nb\nc\n", "a\nc\n")).toEqual({ added: [], removed: [1] });
  });

  test("新規作成（Write）は全行が追加", () => {
    expect(changedOffsets("", "x\ny\n")).toEqual({ added: [0, 1], removed: [] });
  });
});

describe("touches", () => {
  const content = "l1\nanchor\nnew1\nnew2\nl5\n";
  test("変わった行がグループの行に重なれば true", () => {
    // new_string = "anchor\nnew1\nnew2" のうち、変わったのは 1, 2 行目（0 始まり）
    expect(touches(content, "anchor\nnew1\nnew2", [1, 2], [3])).toBe(true);
  });
  test("目印の行にしか重ならなければ false", () => {
    expect(touches(content, "anchor\nnew1\nnew2", [1, 2], [2])).toBe(false);
  });
  test("テキストがファイル中に見つからなければ false", () => {
    expect(touches(content, "missing text", [0], [1, 2, 3])).toBe(false);
  });
});

describe("functionDiff", () => {
  test("変更のない行は空白、変わった行は +/- を付け、開始行を見出しに入れる", () => {
    const diff = functionDiff("def f():\n    return 1\n", "def f():\n    return 2\n", 10, 12);
    expect(diff.split("\n")).toEqual(["@@ -10 +12 @@", " def f():", "-    return 1", "+    return 2"]);
  });

  test("追加された関数はすべて +", () => {
    expect(functionDiff("", "a\nb\n", 0, 3).split("\n")).toEqual(["@@ -0 +3 @@", "+a", "+b"]);
  });
});

test("linesOf は 1 始まり・両端含む", () => {
  expect(linesOf("a\nb\nc\nd", 2, 3)).toBe("b\nc");
});
