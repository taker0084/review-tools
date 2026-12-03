import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { analyze, buildFunctionChanges, editMatches, groupByFunction } from "../src/core/analyze";
import type { FileDiff } from "../src/core/git";
import type { EditRecord } from "../src/core/transcript";
import type { FunctionChange } from "../src/shared/types";
import { initRepo, tempDir, TranscriptBuilder, writeFile } from "./helpers";

const span = (name: string, startLine: number, endLine: number) => ({ name, startLine, endLine });

describe("groupByFunction", () => {
  const fd: FileDiff = {
    oldPath: "a.py",
    newPath: "a.py",
    hunks: [
      { oldStart: 2, oldCount: 1, newStart: 2, newCount: 2, lines: ["-    return 1", "+    x = 1", "+    return x"] },
      { oldStart: 6, oldCount: 0, newStart: 7, newCount: 2, lines: ["+", "+IMPORTANT = 1"] },
      { oldStart: 9, oldCount: 1, newStart: 10, newCount: 1, lines: ["-", "+  "] },
    ],
  };
  const oldSpans = [span("f", 1, 2)];
  const newSpans = [span("f", 1, 3)];

  test("削除行は旧ファイル、追加行は新ファイルの関数に振り分ける", () => {
    const groups = groupByFunction(fd, oldSpans, newSpans, true);
    expect(groups.map((g) => [g.name, g.added, g.removed])).toEqual([
      ["f", [2, 3], [2]],
      // 意味のある行を含むグループでは、同じグループの空行の出し入れも残す
      ["(top-level)", [7, 8, 10], [9]],
    ]);
  });

  test("空行の出し入れだけのグループは捨てる", () => {
    const onlyBlank: FileDiff = { ...fd, hunks: [fd.hunks[2]!] };
    expect(groupByFunction(onlyBlank, oldSpans, newSpans, true)).toEqual([]);
  });

  test("対応していない言語はファイル全体で 1 グループ", () => {
    expect(groupByFunction(fd, [], [], false).map((g) => g.name)).toEqual(["(file)"]);
  });
});

describe("editMatches", () => {
  const newContent = "def f():\n    x = 1\n    return x\n\ndef g():\n    pass\n";
  const g = { added: [2], removed: [] as number[] };

  test("編集で実際に変わった行がグループの行に重なれば紐付く", () => {
    expect(editMatches({ tool: "Edit", oldText: "    return 1", newText: "    x = 1\n    return x" }, g, newContent, "", undefined)).toBe(true);
  });

  test("挿入位置の目印に使っただけの行では紐付かない", () => {
    // g の直前に関数を挿入する編集（"def g():" は目印）
    const anchor = { tool: "Edit" as const, oldText: "def g():", newText: "def h():\n    pass\n\ndef g():" };
    const content = "def f():\n    pass\n\ndef h():\n    pass\n\ndef g():\n    pass\n";
    expect(editMatches(anchor, { added: [7], removed: [] }, content, "", undefined)).toBe(false); // g の行
    expect(editMatches(anchor, { added: [4, 5], removed: [] }, content, "", undefined)).toBe(true); // h の行
  });

  test("削除だけの編集は base 側の削除行と照合する", () => {
    const old = "keep\ndef legacy():\n    return 42\n";
    const edit = { tool: "Edit" as const, oldText: "def legacy():\n    return 42\n", newText: "" };
    expect(editMatches(edit, { added: [], removed: [2, 3] }, "keep\n", old, undefined)).toBe(true);
  });

  test("Write の後に書き換えられても、関数の今の本文が Write 内容に含まれれば紐付く", () => {
    const content = "a\ndef f():\n    pass\nchanged later\n";
    const write = { tool: "Write" as const, oldText: "", newText: "a\ndef f():\n    pass\noriginal\n" };
    expect(editMatches(write, { added: [2, 3], removed: [] }, content, "", span("f", 2, 3))).toBe(true);
  });
});

describe("buildFunctionChanges", () => {
  const edit = (newText: string, oldText = "", tool: EditRecord["tool"] = "Edit"): EditRecord => ({
    sessionId: "s",
    cwd: "/repo",
    uuid: "u",
    timestamp: "2026-12-01T00:00:00Z",
    tool,
    file: "/repo/a.py",
    oldText,
    newText,
    intent: { prompt: "直して", assistantText: ["0 以下を弾きます"] },
  });

  test("状態（追加・変更・削除）、開く行、関数丸ごとの差分、意図を組み立てる", () => {
    const oldContent = "def keep():\n    return 1\n\ndef gone():\n    return 2\n";
    const newContent = "def keep():\n    return 10\n\ndef fresh():\n    return 3\n";
    const fd: FileDiff = {
      oldPath: "a.py",
      newPath: "a.py",
      hunks: [
        { oldStart: 2, oldCount: 1, newStart: 2, newCount: 1, lines: ["-    return 1", "+    return 10"] },
        { oldStart: 4, oldCount: 2, newStart: 4, newCount: 2, lines: ["-def gone():", "-    return 2", "+def fresh():", "+    return 3"] },
      ],
    };
    const changes = buildFunctionChanges({
      fd,
      oldContent,
      newContent,
      oldSpans: [span("keep", 1, 2), span("gone", 4, 5)],
      newSpans: [span("keep", 1, 2), span("fresh", 4, 5)],
      edits: [edit("    return 10", "    return 1")],
    });
    const byName = Object.fromEntries(changes.map((c) => [c.name, c]));

    expect(byName.keep).toMatchObject({ status: "modified", line: 2 });
    expect(byName.keep!.diff.split("\n")).toEqual(["@@ -1 +1 @@", " def keep():", "-    return 1", "+    return 10"]);
    expect(byName.keep!.intents).toEqual([
      { prompt: "直して", assistantText: ["0 以下を弾きます"], timestamp: "2026-12-01T00:00:00Z", sessionId: "s", cwd: "/repo", tool: "Edit" },
    ]);
    expect(byName.gone).toMatchObject({ status: "deleted", intents: [] });
    expect(byName.fresh).toMatchObject({ status: "added", line: 4, intents: [] });
  });

  test("ファイルごと追加・削除された関数外の変更の状態", () => {
    const added = buildFunctionChanges({
      fd: { oldPath: null, newPath: "x.md", hunks: [{ oldStart: 0, oldCount: 0, newStart: 1, newCount: 1, lines: ["+hi"] }] },
      oldContent: "",
      newContent: "hi\n",
      oldSpans: [],
      newSpans: [],
      edits: [],
    });
    expect(added).toMatchObject([{ name: "(file)", status: "added", line: 1 }]);

    const deleted = buildFunctionChanges({
      fd: { oldPath: "x.md", newPath: null, hunks: [{ oldStart: 1, oldCount: 1, newStart: 0, newCount: 0, lines: ["-hi"] }] },
      oldContent: "hi\n",
      newContent: "",
      oldSpans: [],
      newSpans: [],
      edits: [],
    });
    expect(deleted).toMatchObject([{ name: "(file)", status: "deleted", line: 1 }]);
  });
});

describe("analyze（実際の git リポジトリとセッションログで）", () => {
  let repo: Awaited<ReturnType<typeof tempDir>>;
  let logs: Awaited<ReturnType<typeof tempDir>>;
  let changes: FunctionChange[];

  beforeAll(async () => {
    repo = await tempDir();
    logs = await tempDir();
    await initRepo(repo.path, {
      "app.py": "class Cart:\n    def add(self, item, qty):\n        self.items.append((item, qty))\n\n\ndef legacy_helper():\n    return 42\n",
      "server.go": "package main\n\nfunc (s *Server) Start() error {\n\treturn nil\n}\n",
    });
    // 作業ツリーの変更（Claude がしたことにする）
    await writeFile(
      repo.path,
      "app.py",
      "class Cart:\n    def add(self, item, qty):\n        if qty <= 0:\n            raise ValueError(\"qty\")\n        self.items.append((item, qty))\n",
    );
    await writeFile(repo.path, "server.go", "package main\n\nfunc (s *Server) Start() error {\n\tif s.port <= 0 {\n\t\treturn errBadPort\n\t}\n\treturn nil\n}\n");
    await writeFile(repo.path, "notes.md", "# memo\n");

    const app = join(repo.path, "app.py");
    const transcript = new TranscriptBuilder()
      .prompt("数量 0 以下を弾いて")
      .think("add に検証を足します。")
      .edit(app, "        self.items.append((item, qty))", '        if qty <= 0:\n            raise ValueError("qty")\n        self.items.append((item, qty))')
      .say("使われていない legacy_helper も消します。")
      .edit(app, "\n\ndef legacy_helper():\n    return 42\n", "\n")
      .toJsonl();
    await writeFile(join(logs.path, "proj"), "s.jsonl", transcript);

    changes = (await analyze(repo.path, { projectsDir: logs.path })).functions;
  });
  afterAll(async () => {
    await repo.cleanup();
    await logs.cleanup();
  });

  const find = (file: string, name: string) => changes.find((c) => c.file === file && c.name === name);

  test("関数ごとにまとまる", () => {
    expect(changes.map((c) => `${c.file}::${c.name}:${c.status}`).sort()).toEqual([
      "app.py::Cart.add:modified",
      "app.py::legacy_helper:deleted",
      "notes.md::(file):added",
      "server.go::Server.Start:modified",
    ]);
  });

  test("編集の直前の発言が意図として紐付く", () => {
    expect(find("app.py", "Cart.add")!.intents.map((i) => i.assistantText.at(-1))).toEqual(["add に検証を足します。"]);
    expect(find("app.py", "legacy_helper")!.intents.map((i) => i.assistantText.at(-1))).toEqual(["使われていない legacy_helper も消します。"]);
  });

  test("ログにない変更は意図なし", () => {
    expect(find("server.go", "Server.Start")!.intents).toEqual([]);
    expect(find("notes.md", "(file)")!.intents).toEqual([]);
  });
});
