---
name: claude-change-review
description: Review the uncommitted changes Claude Code made in a git repository, function by function, next to what Claude was trying to do when it wrote them. Opens a local browser UI that pairs each changed function's diff with the user's prompt and Claude's message from the Claude Code session log, adds a one-line interpretation, and lets the user ask Claude about selected lines in the original session. Use when the user wants to review, check, or understand changes Claude Code made ("review what Claude changed", "show me the changes by function", "why did Claude write this?").
version: "1.0"
---

# Claude Change Review

A local review screen for changes written by Claude Code. For each changed function it shows:

- **The diff of the whole function**, with unchanged parts folded
- **The intent**: the user's instruction and what Claude said right before the edit, taken from the Claude Code session log (`~/.claude/projects/`)
- **Claude's interpretation**: one or two sentences on what the change does and why
- **Ask Claude**: select diff lines and ask about them, either by resuming the session that wrote the change ("In original session") or from the diff alone ("Diff only")
- **Reviewed marks** per function, which reset when the function changes again

Supported languages for function detection: TypeScript, JavaScript, Go, Python, Rust. Other files are shown as whole-file changes.

The app is bundled in this skill under `app/` (a Bun server with a React UI). The default action is to **open the review screen**. Only summarize in chat when the user asks for that, or when the screen cannot be opened (see "Summary in chat").

## 1. Check the requirements

Run these and stop with a clear message if one is missing:

```sh
bun --version     # 1.4 or later. If missing, ask the user to install Bun (bun.sh)
git --version
claude --version  # Claude Code, logged in. Used for interpretations and questions
```

Find the repository to review. Use the user's current project unless they name another:

```sh
git -C <path> rev-parse --show-toplevel
```

By default the screen shows uncommitted changes (including untracked files) against `HEAD`. If the user wants to review a whole branch, pass `--base <ref>` (for example `--base main`).

## 2. Set up the app

Pick the app folder:

- If this skill's files are on disk (for example in a skills folder) and `app/package.json` exists there, use that `app/` folder.
- Otherwise create a fresh folder, for example `${TMPDIR:-/tmp}/claude-change-review-1.0/`, and write every file under this skill's `app/` into it **exactly as shipped**, keeping the relative paths. Do not retype, shorten or change any file.

Then install the dependencies once (skip if `node_modules/` already exists):

```sh
cd <app folder> && bun install --frozen-lockfile --production
```

This downloads the npm packages listed in `package.json`, including the tree-sitter grammars. A note like "Blocked N postinstalls" is expected and harmless: those scripts build native tree-sitter bindings, and the app uses the bundled WebAssembly grammars instead. Do not run them.

## 3. Open the review screen

Choose the language: pass `--lang ja` when the user is writing in Japanese, otherwise `--lang en`. The user can switch EN / JA in the screen later.

Start the server **in the background** (it keeps running while the user reviews):

```sh
bun <app folder>/src/server.ts --repo <repository> --lang <en|ja> [--base <ref>]
```

- If the environment variable `CMUX_WORKSPACE_ID` is set, add `--cmux` to open the screen in a pane next to the terminal.
- The first line of output is `review-tools: http://127.0.0.1:<port>/ (...)`. Give that URL to the user. Open it in their browser when they ask you to, or when they asked to "open" the review (`open <url>` on macOS, `xdg-open <url>` on Linux, `start <url>` on Windows).

Then tell the user briefly how to use it:

| Where | What it shows |
|---|---|
| Left | Changed functions. `A` added / `M` modified / `D` deleted; `?` means no intent was found |
| Center | The function's diff. Click `⋯ N unchanged lines` to expand |
| Right | Claude's interpretation, the question box, and the prompt and Claude's message at the time |

Keys: `j`/`k` next/previous function, `n` next unreviewed, `x` mark reviewed, `a` focus the question box, `o` open in Zed, `r` reload. Click a diff line (Shift+click for a range), type a question and press Enter to ask about it.

The screen refreshes every 4 seconds, so it can stay open while Claude keeps working.

## 4. When the user is done

Stop the server process you started. If you created the app folder in step 2, offer to delete it. The interpretation cache stays in `<repository>/.git/review-tools/` (never committed); it can be deleted at any time.

## Summary in chat

Only when the user asks for a summary instead of the screen, or the screen cannot be opened:

```sh
bun <app folder>/src/cli.ts --repo <repository> [--base <ref>]
```

This prints JSON: `functions[]` with `file`, `name`, `status`, `line`, `diff`, and `intents[]` (each with `prompt`, `assistantText` (oldest first; the last one was said right before the edit), `timestamp`, `sessionId`). Summarize per function, in the user's language:

- the file and function name, and whether it was added, modified or deleted
- what the change does, from the diff
- why, from the last `assistantText` and the `prompt` of the latest intent. If `intents` is empty, say the intent is unknown (the change was made outside Claude Code's Edit/Write, or rewritten afterwards)

Keep it short and group functions by file. Add `--summary` instead for a one-line-per-function list.

## What it accesses

- **Reads** the repository's git diff and files, and Claude Code session logs in `~/.claude/projects/` for this repository (last 7 days by default; change with `--since <days>`).
- **Writes** only the interpretation cache in `<repository>/.git/review-tools/`. It never edits the repository's files.
- **Runs** `claude -p` for interpretations (model `haiku`) and questions, with only the Read, Grep and Glob tools allowed. This uses the user's own Claude Code login and usage. User settings, hooks, plugins and MCP servers are not loaded for these calls.
- **Network**: the server listens on `127.0.0.1` only and accepts requests from the same origin. `bun install` downloads packages from the npm registry.
- **Optional**: `o` / "Open in Zed" runs the `zed` command.

## Limitations

- Changes made through Bash (for example `sed`), or later overwritten by another edit, show as "intent unknown".
- The session log is an internal Claude Code format and may stop being readable in a future version.
- "In original session" loads the whole original session, so long sessions take more time and tokens.
- Only Zed is supported for "Open in editor".
