import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { collectDiff, parseUnifiedDiff, resolveBase, showAtBase } from "../src/core/git";
import { initRepo, sh, tempDir, writeFile } from "./helpers";

describe("parseUnifiedDiff", () => {
  test("変更・新規・削除ファイルとハンクを分解する", () => {
    const text = [
      "diff --git a/a.py b/a.py",
      "index 1..2 100644",
      "--- a/a.py",
      "+++ b/a.py",
      "@@ -3,2 +3,3 @@ def f():",
      "-    x = 1",
      "-    y = 2",
      "+    x = 10",
      "+    y = 20",
      "+    z = 30",
      "@@ -10 +11,0 @@",
      "-gone",
      "diff --git a/new.go b/new.go",
      "new file mode 100644",
      "--- /dev/null",
      "+++ b/new.go",
      "@@ -0,0 +1 @@",
      "+package main",
      "diff --git a/old.rs b/old.rs",
      "deleted file mode 100644",
      "--- a/old.rs",
      "+++ /dev/null",
      "@@ -1 +0,0 @@",
      "-fn main() {}",
      "",
    ].join("\n");

    const files = parseUnifiedDiff(text);
    expect(files.map((f) => [f.oldPath, f.newPath])).toEqual([
      ["a.py", "a.py"],
      [null, "new.go"],
      ["old.rs", null],
    ]);
    expect(files[0]!.hunks).toEqual([
      { oldStart: 3, oldCount: 2, newStart: 3, newCount: 3, lines: ["-    x = 1", "-    y = 2", "+    x = 10", "+    y = 20", "+    z = 30"] },
      { oldStart: 10, oldCount: 1, newStart: 11, newCount: 0, lines: ["-gone"] },
    ]);
    // 件数の省略（"-0,0 +1"）は 1 として扱う
    expect(files[1]!.hunks[0]).toMatchObject({ oldStart: 0, oldCount: 0, newStart: 1, newCount: 1 });
  });

  test("ハンク内の '--- ' で始まる削除行をヘッダと取り違えない", () => {
    const text = ["diff --git a/x b/x", "--- a/x", "+++ b/x", "@@ -1 +1 @@", "--- comment", "+++ comment", ""].join("\n");
    const [f] = parseUnifiedDiff(text);
    expect(f!.oldPath).toBe("x");
    expect(f!.hunks[0]!.lines).toEqual(["--- comment", "+++ comment"]);
  });
});

describe("作業ツリーとの差分", () => {
  let dir: Awaited<ReturnType<typeof tempDir>>;
  beforeAll(async () => {
    dir = await tempDir();
    await initRepo(dir.path, { "a.txt": "one\ntwo\n", "gone.txt": "bye\n" });
    await writeFile(dir.path, "a.txt", "one\nTWO\n");
    await sh(dir.path, "git", "rm", "-q", "gone.txt");
    await writeFile(dir.path, "new.txt", "hello\nworld\n");
  });
  afterAll(() => dir.cleanup());

  test("変更・削除・未追跡ファイルをすべて含む", async () => {
    const files = await collectDiff(dir.path, "HEAD");
    const byPath = Object.fromEntries(files.map((f) => [f.newPath ?? f.oldPath, f]));
    expect(byPath["a.txt"]!.hunks[0]!.lines).toEqual(["-two", "+TWO"]);
    expect(byPath["gone.txt"]!.newPath).toBeNull();
    expect(byPath["new.txt"]).toMatchObject({ oldPath: null, newPath: "new.txt" });
    expect(byPath["new.txt"]!.hunks[0]!.lines).toEqual(["+hello", "+world"]);
  });

  test("base 時点の内容を読める。存在しなければ null", async () => {
    expect(await showAtBase(dir.path, "HEAD", "gone.txt")).toBe("bye\n");
    expect(await showAtBase(dir.path, "HEAD", "new.txt")).toBeNull();
  });
});

describe("resolveBase", () => {
  test("コミットがないリポジトリでは HEAD を空ツリーとして扱う", async () => {
    const dir = await tempDir();
    try {
      await sh(dir.path, "git", "init", "-q");
      await writeFile(dir.path, "a.txt", "x\n");
      const base = await resolveBase(dir.path, "HEAD");
      expect(base).not.toBe("HEAD");
      const files = await collectDiff(dir.path, base);
      expect(files.map((f) => f.newPath)).toEqual(["a.txt"]);
      expect(await showAtBase(dir.path, base, "a.txt")).toBeNull();
    } finally {
      await dir.cleanup();
    }
  });

  test("存在しない ref はエラー", async () => {
    const dir = await tempDir();
    try {
      await initRepo(dir.path, { "a.txt": "x\n" });
      await expect(resolveBase(dir.path, "no-such-branch")).rejects.toThrow("base not found");
    } finally {
      await dir.cleanup();
    }
  });
});
