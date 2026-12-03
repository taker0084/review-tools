import { describe, expect, test } from "bun:test";
import { utimes } from "node:fs/promises";
import { join } from "node:path";
import { collectEdits, editsFromTranscript } from "../src/core/transcript";
import { tempDir, TranscriptBuilder, writeFile } from "./helpers";

const ROOT = "/repo";

describe("editsFromTranscript", () => {
  test("編集と、その直前の発言・元の指示を取り出す", () => {
    const raw = new TranscriptBuilder()
      .prompt("数量のチェックを入れて")
      .say("まず現状を確認します。")
      .tool("Read", { file_path: "/repo/app.py" })
      .think("0 以下を弾くようにします。")
      .edit("/repo/app.py", "a", "b")
      .toJsonl();

    const [e] = editsFromTranscript(raw, ROOT);
    expect(e).toMatchObject({ tool: "Edit", file: "/repo/app.py", oldText: "a", newText: "b", sessionId: "session-1", cwd: "/work" });
    expect(e!.intent).toEqual({
      prompt: "数量のチェックを入れて",
      // thinking ブロック（合間の発言の要約）も拾い、最後が編集の直前
      assistantText: ["まず現状を確認します。", "0 以下を弾くようにします。"],
    });
  });

  test("発言は直近 3 件まで", () => {
    const b = new TranscriptBuilder().prompt("p");
    for (const t of ["1", "2", "3", "4"]) b.say(t);
    const [e] = editsFromTranscript(b.edit("/repo/a.ts", "x", "y").toJsonl(), ROOT);
    expect(e!.intent.assistantText).toEqual(["2", "3", "4"]);
  });

  test("失敗した編集・リポジトリ外の編集は除く", () => {
    const raw = new TranscriptBuilder()
      .prompt("p")
      .edit("/repo/a.ts", "x", "y", { error: true })
      .edit("/other/a.ts", "x", "y")
      .edit("/repository/a.ts", "x", "y") // 接頭辞だけ同じ別ディレクトリ
      .edit("/repo/b.ts", "x", "y")
      .toJsonl();
    expect(editsFromTranscript(raw, ROOT).map((e) => e.file)).toEqual(["/repo/b.ts"]);
  });

  test("MultiEdit は 1 件ずつ、Write は全体を新しいテキストとして扱う", () => {
    const raw = new TranscriptBuilder()
      .prompt("p")
      .tool("MultiEdit", { file_path: "/repo/a.ts", edits: [{ old_string: "a", new_string: "b" }, { old_string: "c", new_string: "d" }] })
      .write("/repo/new.ts", "content")
      .toJsonl();
    expect(editsFromTranscript(raw, ROOT).map((e) => [e.tool, e.oldText, e.newText])).toEqual([
      ["MultiEdit", "a", "b"],
      ["MultiEdit", "c", "d"],
      ["Write", "", "content"],
    ]);
  });

  test("system-reminder を指示から除き、メタ情報のエントリは指示として扱わない", () => {
    const raw = new TranscriptBuilder()
      .prompt("本当の指示<system-reminder>内部メモ</system-reminder>")
      .prompt("<command-name>/clear</command-name>", { isMeta: true })
      .edit("/repo/a.ts", "x", "y")
      .toJsonl();
    expect(editsFromTranscript(raw, ROOT)[0]!.intent.prompt).toBe("本当の指示");
  });

  test("壊れた行（書き込み途中など）は飛ばす", () => {
    const raw = new TranscriptBuilder().prompt("p").edit("/repo/a.ts", "x", "y").toJsonl() + '{"type":"assis';
    expect(editsFromTranscript(raw, ROOT)).toHaveLength(1);
  });
});

describe("collectEdits", () => {
  test("期間内のセッションだけを、時刻順に集める", async () => {
    const dir = await tempDir();
    try {
      const projects = join(dir.path, "projects");
      const recent = new TranscriptBuilder("s-new").prompt("p").edit("/repo/a.ts", "x", "y").toJsonl();
      const old = new TranscriptBuilder("s-old").prompt("p").edit("/repo/b.ts", "x", "y").toJsonl();
      const unrelated = new TranscriptBuilder("s-other").prompt("p").edit("/elsewhere/c.ts", "x", "y").toJsonl();
      await writeFile(projects, "proj-a/s-new.jsonl", recent);
      await writeFile(projects, "proj-b/s-old.jsonl", old);
      await writeFile(projects, "proj-c/s-other.jsonl", unrelated);
      const tenDaysAgo = new Date(Date.now() - 10 * 24 * 3600 * 1000);
      await utimes(join(projects, "proj-b/s-old.jsonl"), tenDaysAgo, tenDaysAgo);

      const edits = await collectEdits("/repo", 7, projects);
      expect(edits.map((e) => e.sessionId)).toEqual(["s-new"]);
    } finally {
      await dir.cleanup();
    }
  });

  test("ログのディレクトリがなければ空", async () => {
    expect(await collectEdits("/repo", 7, "/no/such/dir")).toEqual([]);
  });
});
