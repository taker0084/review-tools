// git diff を -U0 で取り、ファイルごとのハンクに分解する。

export interface Hunk {
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
  /** "+..." / "-..." の生の行 */
  lines: string[];
}

export interface FileDiff {
  /** null は新規ファイル */
  oldPath: string | null;
  /** null は削除されたファイル */
  newPath: string | null;
  hunks: Hunk[];
}

const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";

async function git(cwd: string, args: string[]): Promise<string> {
  const proc = Bun.spawn(["git", "-c", "core.quotePath=false", ...args], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (code !== 0) throw new Error(`git ${args.join(" ")} failed: ${err.trim()}`);
  return out;
}

export async function repoRoot(cwd: string): Promise<string> {
  return (await git(cwd, ["rev-parse", "--show-toplevel"])).trim();
}

/** .git ディレクトリの絶対パス（worktree でも正しい場所を返す） */
export async function gitDir(root: string): Promise<string> {
  return (await git(root, ["rev-parse", "--absolute-git-dir"])).trim();
}

/** 比較の基準。HEAD がなければ空ツリー。 */
export async function resolveBase(root: string, base: string): Promise<string> {
  try {
    await git(root, ["rev-parse", "--verify", "-q", `${base}^{commit}`]);
    return base;
  } catch {
    if (base === "HEAD") return EMPTY_TREE;
    throw new Error(`base not found: ${base}`);
  }
}

/** base 時点のファイル内容。存在しなければ null。 */
export async function showAtBase(root: string, base: string, path: string): Promise<string | null> {
  if (base === EMPTY_TREE) return null;
  try {
    return await git(root, ["show", `${base}:${path}`]);
  } catch {
    return null;
  }
}

export function parseUnifiedDiff(text: string): FileDiff[] {
  const files: FileDiff[] = [];
  let file: FileDiff | null = null;
  let hunk: Hunk | null = null;

  for (const line of text.split("\n")) {
    if (line.startsWith("diff --git ")) {
      file = { oldPath: null, newPath: null, hunks: [] };
      files.push(file);
      hunk = null;
    } else if (!file) {
      continue;
    } else if (line.startsWith("--- ") && !hunk) {
      file.oldPath = line === "--- /dev/null" ? null : line.slice(6);
    } else if (line.startsWith("+++ ") && !hunk) {
      file.newPath = line === "+++ /dev/null" ? null : line.slice(6);
    } else if (line.startsWith("@@")) {
      const m = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
      if (!m) continue;
      hunk = {
        oldStart: Number(m[1]),
        oldCount: m[2] === undefined ? 1 : Number(m[2]),
        newStart: Number(m[3]),
        newCount: m[4] === undefined ? 1 : Number(m[4]),
        lines: [],
      };
      file.hunks.push(hunk);
    } else if (hunk && (line.startsWith("+") || line.startsWith("-"))) {
      hunk.lines.push(line);
    }
  }
  return files;
}

/** 作業ツリー（未追跡ファイルを含む）と base の差分。 */
export async function collectDiff(root: string, base: string): Promise<FileDiff[]> {
  const tracked = parseUnifiedDiff(
    await git(root, ["diff", base, "--no-color", "--no-ext-diff", "-U0", "--find-renames"]),
  );

  const untrackedList = (await git(root, ["ls-files", "--others", "--exclude-standard", "-z"]))
    .split("\0")
    .filter(Boolean);
  const untracked: FileDiff[] = [];
  for (const path of untrackedList) {
    const content = await Bun.file(`${root}/${path}`).text();
    const lines = content.endsWith("\n") ? content.slice(0, -1).split("\n") : content.split("\n");
    untracked.push({
      oldPath: null,
      newPath: path,
      hunks: [
        {
          oldStart: 0,
          oldCount: 0,
          newStart: 1,
          newCount: lines.length,
          lines: lines.map((l) => "+" + l),
        },
      ],
    });
  }
  return [...tracked, ...untracked];
}
