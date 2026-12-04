# review-tools

[English](README.md) | 日本語

Claude Code が書いた変更を、**関数ごとに「差分」と「そのとき Claude が何をしようとしていたか」を並べて**レビューするツール。

![画面イメージ](docs/screenshot.png)

- **関数ごとの差分** — 作業ツリーの変更を関数単位にまとめ、関数全体を色付きで表示（変更のない部分は折りたたみ）
- **変更の意図** — Claude Code のセッションログから、その変更を書いた直前の Claude の発言と、元になった指示を紐付ける
- **Claude の解釈** — 「この変更は何をしているか・なぜか」を 1〜2 文で要約
- **その場で質問** — 差分の行を選んで質問。その変更を書いたセッションの続きとして聞けるので、当時の判断を答えてもらえる
- **確認済みの管理** — 関数ごとにチェック。後から変更されたら未確認に戻る

対応言語: TypeScript / JavaScript / Go / Python / Rust

画面と Claude の回答は日本語と英語に対応（画面右上の `EN` / `JA` で切り替え）。

## 必要なもの

- [Bun](https://bun.sh) 1.4 以上（1.4.5 で動作確認）
- git
- [Claude Code](https://claude.com/claude-code)（ログイン済みの `claude` コマンド）
  - 変更の意図は Claude Code のセッションログ（`~/.claude/projects/`）から読む
  - 解釈と質問は `claude -p` を使う（いつものログインのまま動き、API キーは不要）
- 任意: [Zed](https://zed.dev)（「Zed で開く」）、[cmux](https://cmux.com)（ターミナルの隣に画面を開く）

## エージェントのスキルとして使う

[Agensi](https://agensi.io/skills/review-claude-code-changes-function-by-function) で無料のスキルとして公開しています。スキルを入れたエージェントに「変更をレビューして」と頼むと、このツールを取得して画面を開きます。

## インストール

```sh
git clone https://github.com/taker0084/review-tools.git
cd review-tools
bun install
```

どのリポジトリからでも呼べるように、シェルの設定に関数を足しておくと便利です。

```sh
# ~/.zshrc など（パスは clone した場所に合わせる）
review() { bun ~/review-tools/src/server.ts --repo "${1:-.}" --cmux; }
```

## 使い方

### 1. Claude Code に作業してもらう

いつもどおり Claude Code で実装を頼みます。特別な設定はいりません。

### 2. レビュー画面を開く

```sh
cd <対象のリポジトリ>
bun ~/review-tools/src/server.ts --repo .          # 表示された URL をブラウザで開く
bun ~/review-tools/src/server.ts --repo . --cmux   # cmux 内なら隣のペインに開く
```

コミットしていない変更（未追跡ファイルを含む）が、`HEAD` との差分として関数ごとに並びます。
4 秒ごとに取り直すので、Claude Code が作業を続けている間も開いたままで構いません。

### 3. 関数ごとに確認する

| 場所 | 見るもの |
|---|---|
| 左 | 変更された関数の一覧。`A` 追加 / `M` 変更 / `D` 削除、`?` は意図が見つからない変更 |
| 中央 | 関数全体の差分。`⋯ 変更のない N 行` はクリックで展開 |
| 右 | Claude の解釈、質問欄、そのときの Claude の発言と指示 |

画面の幅が狭いとき（cmux の分割ペインなど）は、一覧 → 意図 → 差分 の順に縦に並びます。

### 4. 気になる行を Claude に聞く

差分の行をクリック（Shift+クリックで範囲）して、質問を入力し Enter で送ります。行を選ばなければ関数全体についての質問になります。

| 聞き方 | 仕組み | 向いている場面 |
|---|---|---|
| 当時の文脈で | その変更を書いたセッションを再開して聞く（`--resume --fork-session`）。元のセッションには書き足さず、分岐も保存しない | 「なぜこう書いた？」と判断の理由を知りたい |
| 差分だけで | 差分と当時の記録だけを渡して新しく聞く | 意図が見つからない変更。手早く聞きたい |

どちらも Claude が使えるのは Read / Grep / Glob だけなので、質問してもファイルは書き換わりません。

### キー操作

| キー | 動作 |
|---|---|
| `j` / `k` | 次 / 前の関数 |
| `n` | 次の未確認の関数 |
| `x` | 確認済みにする / 戻す |
| `o` | Zed でその行を開く |
| `a` | 質問欄へ |
| `Esc` | 行の選択を解除 |
| `r` | 再読み込み |

### オプション

```sh
bun src/server.ts [--repo <path>] [--base <ref>] [--since <days>] [--port <n>] [--lang en|ja] [--cmux]
```

| オプション | 既定 | 説明 |
|---|---|---|
| `--repo` | カレント | 対象の git リポジトリ |
| `--base` | `HEAD` | 比較の基準（例: `main` でブランチ全体をレビュー）。コミットがなければ空の状態と比べる |
| `--since` | `7` | セッションログを遡る日数 |
| `--port` | `0`（空きポート） | 画面のポート |
| `--lang` | ロケールから判定 | 画面と Claude の回答の言語の初期値（`en` / `ja`）。省略時は `LC_ALL` → `LC_MESSAGES` → `LANG` のうち最初に設定されているものが `ja` で始まれば日本語、それ以外は英語。画面右上の `EN` / `JA` でも切り替えられ、選んだ言語はブラウザに保存される |
| `--cmux` | – | `cmux browser open-split` で隣のペインに開く |

画面を使わず、結果を JSON や一覧で見ることもできます（`--repo` / `--base` / `--since` / `--lang` は画面と同じ）。

```sh
bun src/cli.ts --repo .            # JSON
bun src/cli.ts --repo . --summary  # 1 関数 1 行の一覧
```

## 仕組み

1. `git diff`（未追跡ファイルを含む）の各行を、tree-sitter で求めた「その行を含む最も内側の関数」に振り分ける
2. `~/.claude/projects/**/*.jsonl` から、そのリポジトリへの Edit / MultiEdit / Write を集める
3. 各編集で**実際に変わった行**が関数の変更行に重なれば、その編集の直前の発言と指示を意図として紐付ける
4. 解釈は `claude -p --model haiku` で作り、対象リポジトリの `.git/review-tools/` に差分の内容と言語ごとにキャッシュする

`claude` を呼ぶときは、ユーザー設定（フック・プラグイン）と MCP を読み込まない。別の実行ファイルを使うときは環境変数 `REVIEW_TOOLS_CLAUDE` を設定する。

## 制限

- Bash（`sed` など）での書き換えや、後から別の編集で上書きされた箇所は「意図不明」になる
- セッションログは Claude Code の内部形式なので、バージョンによって読めなくなる可能性がある
- 「当時の文脈で」は元のセッションを丸ごと読み込むので、長いセッションほど時間とトークンがかかる
- 「Zed で開く」は `zed` コマンドを使う（ほかのエディタは未対応）

## 開発

```sh
bun test                # テスト
bun check               # 型チェック
bun run build:skill v1.0.0   # 配布用の SKILL.md を dist/skill/ に書き出す（push 済みのタグとコミットを埋め込む）
```

UI とロジックは HTTP API だけでつながり、UI は `shared/` 以外のサーバー側コードを読み込まない。

```
src/
  core/        ロジック（HTTP も React も知らない）
    git.ts         git diff（未追跡ファイル含む）をハンクに分解
    functions.ts   tree-sitter で関数の範囲と修飾名を抽出
    transcript.ts  セッションログから編集と意図を抽出
    lineDiff.ts    行単位の差分・照合（純粋関数）
    analyze.ts     変更行を関数に振り分け、意図を紐付け
    interpret.ts   解釈の生成とキャッシュ
    ask.ts         質問の組み立て（どのセッションをどこで再開するか）
    prompts.ts     Claude に渡すプロンプトの文面（言語ごと）
    claude.ts      claude -p の呼び出し（一括 / ストリーミング）
  http/routes.ts HTTP API（入力の検証と応答だけ。ロジックは依存として受け取る）
  shared/      サーバーと UI で共有する型と純粋関数（i18n.ts に対応言語と画面の文言）
  ui/          React（api.ts → hooks.ts → components/。i18n.tsx が表示言語を配る）
  server.ts    依存を組み立てて起動
  cli.ts       JSON / 一覧の出力
test/          bun test（偽の claude・一時 git リポジトリ・組み立てたセッションログを使う）
```

## ライセンス

MIT
