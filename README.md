# review-tools

作業ツリーの差分を関数ごとにまとめ、Claude Code のセッションログからその変更の意図（指示と直前の発言）を紐付けて確認するツール。
各変更について Claude の解釈を付け、気になる行はその場で Claude に質問できる。

## 使い方

```sh
bun install

# レビュー UI（cmux 内なら --cmux でブラウザペインに開く）
bun src/server.ts --repo <対象リポジトリ> --cmux

# JSON / 一覧だけ欲しいとき
bun src/cli.ts --repo <対象リポジトリ> [--summary]

bun test          # テスト
bun check         # 型チェック
```

| オプション | 既定 | 説明 |
|---|---|---|
| `--repo` | カレント | 対象の git リポジトリ |
| `--base` | `HEAD` | 比較の基準（コミットがなければ空ツリー） |
| `--since` | `7` | セッションログを遡る日数 |
| `--port` | `0`（空きポート） | UI のポート（server のみ） |
| `--cmux` | – | `cmux browser open-split` で開く（server のみ） |

キー操作: `j`/`k` 移動、`n` 次の未確認、`x` 確認済み、`o` Zed で開く、`a` 質問欄へ、`Esc` 行の選択解除、`r` 再読込。

- **確認済み** は差分の内容ごとに記録するので、その関数がさらに変更されると未確認に戻る。
- **Claude の解釈** は関数を選ぶと自動で作る（`claude -p --model haiku`）。対象リポジトリの `.git/review-tools/` にキャッシュする。
- **Claude に聞く** は差分の行をクリック（Shift+クリックで範囲）して質問する。
  - 当時の文脈で: その変更を書いたセッションを `--resume --fork-session` で再開して聞く。元のセッションは変更せず、分岐も保存しない
  - 差分だけで: 差分と当時の記録をプロンプトに入れて新しく聞く（軽い。意図不明の変更でも使える）
  - どちらも使えるツールは Read / Grep / Glob だけ（質問でファイルは書き換わらない）

`claude` はいつもの Claude Code のログインで動く。ユーザー設定（フック・プラグイン）と MCP は読まない。
別の実行ファイルを使うときは `REVIEW_TOOLS_CLAUDE` を設定する。

対応言語: TypeScript / JavaScript / Go / Python / Rust（tree-sitter）

## 構成

UI とロジックは HTTP API だけでつながる。UI は `shared/` 以外のサーバー側コードを読み込まない。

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
    claude.ts      claude -p の呼び出し（一括 / ストリーミング）
  http/routes.ts HTTP API（入力の検証と応答だけ。ロジックは依存として受け取る）
  shared/      サーバーと UI で共有する型と純粋関数
  ui/          React（api.ts → hooks.ts → components/）
  server.ts    依存を組み立てて起動
  cli.ts       JSON / 一覧の出力
test/          bun test（偽の claude・一時 git リポジトリ・組み立てたセッションログを使う）
```

## 制限

- Bash（sed 等）での書き換えや、後から別の編集で上書きされた箇所は「意図不明」になる
- セッションログは Claude Code の内部形式なので、バージョンによって読めなくなる可能性がある
- 「当時の文脈で」は元のセッションを丸ごと読み込むので、長いセッションほど時間とトークンがかかる

## ライセンス

MIT
