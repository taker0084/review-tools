# review-tools

English | [日本語](README.ja.md)

Review the changes Claude Code wrote, **function by function, with the diff next to what Claude was trying to do at the time**.

![Review screen](docs/screenshot-en.png)

- **Per-function diffs** — uncommitted changes grouped by function, with the whole function shown and unchanged parts folded
- **The intent** — links each change to the user's instruction and what Claude said right before the edit, from the Claude Code session log
- **Claude's interpretation** — one or two sentences on what the change does and why
- **Ask on the spot** — select diff lines and ask about them. You can ask in the session that wrote the change, so Claude answers with the context it had then
- **Reviewed marks** — check off each function; it goes back to unreviewed if it changes again

Supported languages: TypeScript / JavaScript / Go / Python / Rust

The screen and Claude's answers are available in English and Japanese (switch with `EN` / `JA` at the top right).

## Use it as an agent skill

It is published as a free skill on [Agensi](https://agensi.io/skills/review-claude-code-changes-function-by-function). Ask an agent that has the skill to "review what you changed", and it fetches this tool and opens the screen.

## Requirements

- [Bun](https://bun.sh) 1.4 or later (tested with 1.4.5)
- git
- [Claude Code](https://claude.com/claude-code) (a logged-in `claude` command)
  - Intents are read from Claude Code's session logs (`~/.claude/projects/`)
  - Interpretations and questions use `claude -p` (your usual login; no API key needed)
- Optional: [Zed](https://zed.dev) ("Open in Zed"), [cmux](https://cmux.com) (open the screen next to the terminal)

## Install

```sh
git clone https://github.com/taker0084/review-tools.git
cd review-tools
bun install
```

To call it from any repository, add a function to your shell config:

```sh
# ~/.zshrc etc. (adjust the path to where you cloned it)
review() { bun ~/review-tools/src/server.ts --repo "${1:-.}" --cmux; }
```

## Usage

### 1. Let Claude Code do the work

Ask Claude Code to implement something as usual. No special setup is needed.

### 2. Open the review screen

```sh
cd <your repository>
bun ~/review-tools/src/server.ts --repo .          # open the printed URL in a browser
bun ~/review-tools/src/server.ts --repo . --cmux   # inside cmux, open it in the next pane
```

Uncommitted changes (including untracked files) are listed by function as a diff against `HEAD`.
The screen refreshes every 4 seconds, so you can keep it open while Claude Code keeps working.

### 3. Check each function

| Where | What it shows |
|---|---|
| Left | Changed functions. `A` added / `M` modified / `D` deleted; `?` means no intent was found |
| Center | The whole function's diff. Click `⋯ N unchanged lines` to expand |
| Right | Claude's interpretation, the question box, and what Claude said and the instruction at the time |

On a narrow screen (such as a cmux split pane), the list, the intent and the diff stack vertically.

### 4. Ask Claude about a line

Click a diff line (Shift+click for a range), type a question and press Enter. Without a selection, the question is about the whole function.

| Mode | How it works | Best for |
|---|---|---|
| In original session | Resumes the session that wrote the change (`--resume --fork-session`). Nothing is added to the original session and the fork is not saved | "Why did you write it this way?" — the reasoning behind a decision |
| Diff only | Starts fresh with only the diff and the record from that time | Changes with no intent found, or a quick question |

Either way Claude can only use Read / Grep / Glob, so asking never changes your files.

### Keys

| Key | Action |
|---|---|
| `j` / `k` | Next / previous function |
| `n` | Next unreviewed function |
| `x` | Mark reviewed / unreviewed |
| `o` | Open the line in Zed |
| `a` | Focus the question box |
| `Esc` | Clear the line selection |
| `r` | Reload |

### Options

```sh
bun src/server.ts [--repo <path>] [--base <ref>] [--since <days>] [--port <n>] [--lang en|ja] [--cmux]
```

| Option | Default | Description |
|---|---|---|
| `--repo` | current directory | The git repository to review |
| `--base` | `HEAD` | What to compare against (e.g. `main` to review a whole branch). With no commits, compares against an empty tree |
| `--since` | `7` | How many days of session logs to read |
| `--port` | `0` (any free port) | Port for the screen |
| `--lang` | from the locale | Initial language of the screen and Claude's answers (`en` / `ja`). If omitted, Japanese when the first of `LC_ALL` → `LC_MESSAGES` → `LANG` that is set starts with `ja`, otherwise English. You can also switch with `EN` / `JA` on the screen; the choice is saved in the browser |
| `--cmux` | – | Open the screen in the next pane with `cmux browser open-split` |

You can also get the result as JSON or a list, without the screen (`--repo` / `--base` / `--since` / `--lang` work the same):

```sh
bun src/cli.ts --repo .            # JSON
bun src/cli.ts --repo . --summary  # one line per function
```

## How it works

1. Assign each line of `git diff` (including untracked files) to the innermost function containing it, found with tree-sitter
2. Collect Edit / MultiEdit / Write calls on the repository from `~/.claude/projects/**/*.jsonl`
3. When the lines an edit **actually changed** overlap a function's changed lines, link what Claude said right before that edit, and the instruction, as the intent
4. Interpretations are made with `claude -p --model haiku` and cached per diff content and language in the repository's `.git/review-tools/`

When calling `claude`, user settings (hooks, plugins) and MCP are not loaded. To use a different executable, set the `REVIEW_TOOLS_CLAUDE` environment variable.

## Limitations

- Changes made through Bash (such as `sed`), or later overwritten by another edit, show as "intent unknown"
- Session logs are an internal Claude Code format and may become unreadable in a future version
- "In original session" loads the whole original session, so longer sessions take more time and tokens
- "Open in Zed" uses the `zed` command (other editors are not supported)

## Development

```sh
bun test                     # tests
bun check                    # type check
bun run build:skill v1.0.0   # write the distributable SKILL.md to dist/skill/ (embeds a pushed tag and its commit)
```

The UI and the logic talk only through the HTTP API; the UI imports no server code other than `shared/`.

```
src/
  core/        logic (knows nothing about HTTP or React)
    git.ts         split git diff (including untracked files) into hunks
    functions.ts   function ranges and qualified names with tree-sitter
    transcript.ts  edits and intents from session logs
    lineDiff.ts    line-level diff and matching (pure functions)
    analyze.ts     assign changed lines to functions and link intents
    interpret.ts   generate and cache interpretations
    ask.ts         build questions (which session to resume, and where)
    prompts.ts     prompt text sent to Claude (per language)
    claude.ts      call claude -p (one-shot / streaming)
  http/routes.ts HTTP API (input validation and responses only; logic comes in as dependencies)
  shared/      types and pure functions shared by the server and the UI (i18n.ts: supported languages and UI text)
  ui/          React (api.ts → hooks.ts → components/; i18n.tsx provides the display language)
  server.ts    wire up dependencies and start
  cli.ts       JSON / list output
test/          bun test (with a fake claude, temporary git repositories and generated session logs)
```

## License

MIT
