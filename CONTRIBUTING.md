# 記事の修正とサイトの改善

## 記事の修正を提案する

事前に Issue を立てる必要はありません。**誤字脱字やリンク切れなど、記事の軽微な修正だけなら手元での確認は不要です。**

1. 記事末尾で原稿の言語とファイル名を確認し、「GitHub で修正を提案する」を選びます。英訳が未公開の場合は、英語ページからも日本語の原稿が開きます。
2. GitHub で[原稿](src/content/posts/)を編集します。フォークを求められたら、画面の案内に従ってください。
3. 変更をコミットし、[Pull Request（PR）を送ります](#pr-を送るときの確認事項)。技術的な誤りを直す場合は、根拠となる公式ドキュメントや仕様書へのリンクがあると助かります。

## サイトの不具合を報告する

[不具合報告フォーム](https://github.com/necofuryai/necofuryai.dev/issues/new?template=02-site-issue.yml)に、問題が起きたページの URL と、期待した表示や動作との違いを記入してください。

機能追加やデザインの見直しなど、大きな変更を提案する場合は、作業を始める前に [Issue](https://github.com/necofuryai/necofuryai.dev/issues) でご相談ください。

## PR を送るときの確認事項

記事の軽微な修正を除き、PR を送る前に次のコマンドを実行してください。Node.js 22.23.4 以上と、[package.json](package.json) の `packageManager` で指定したバージョンの pnpm を使います。

```sh
pnpm install --frozen-lockfile
pnpm check
pnpm build
```

`pnpm check` は Astro の警告とエラーで失敗します。ヒントだけなら成功します。コードや設定を変更した場合は、次の3つも実行してください。

```sh
node scripts/ci/check-suppression-config.mjs
node scripts/ci/check-suppressions.mjs
pnpm exec biome ci . --error-on-warnings
```

CI の `quality` チェックは、Biome の警告や、次のような警告を隠す設定があると失敗します。

- actionlint の `-ignore` や `paths.*.ignore`、ShellCheck 連携の無効化
- pnpm の `peerDependencyRules` による例外や `allowedDeprecatedVersions`、Dependency Review の `warn-only: true`
- Node.js の `--no-warnings` や `NODE_NO_WARNINGS=1`、Astro の `--silent`、Vite の `logLevel` に指定した `error` や `silent`
- Rolldown の `onLog` や `onwarn`、Svelte の `warningFilter`、独自のロガーで警告を捨てる処理

警告の表示や検査の合否に関わる設定は、コードから値を確認できるようにしてください。たとえば Dependency Review の `warn-only` には `false` を指定します。Vite では他の設定を展開した後に `logLevel: "info"` を指定してください。開発時とビルド時の両方で Svelte の警告を表示するためです。

CI で実行されない分岐も検査します。たとえば、開発時だけ `vite.logLevel` に `"silent"` を代入するコードや、手動実行のワークフローで `node --no-warnings` を呼び出す処理も対象です。

静的検査では、リポジトリ内の関数やモジュール、シェル変数、子プロセスの引数、GitHub Actions の `container.env` や `GITHUB_ENV` への書き込みを調べます。`eval` に渡す文字列や、生成してから実行するスクリプトも、内容と実行先を追跡できる範囲で検査します。値を確認できない場合や解析の上限を超えた場合は、設定を定数にするか分岐を簡略化してください。

`Build and Check` では、外部プラグインが変更したビルド設定や、Node.js が読み込むプロジェクト内の生成モジュールも検査します。警告を加工する場合は、すべての警告を既定のハンドラーに渡してください。関数の外部の値に依存して転送を確認できない場合も、検査が失敗することがあります。

ビルド時の検査を手元で再現するには、`SITE_ASSETS_SOURCE=placeholder node scripts/ci/run-checked-tool.mjs pnpm build` を実行してください。実行時にしか内容が決まらない `eval` や、親の起動設定を引き継がない子プロセスは個別に確認してください。

Pagefind には `--quiet`、Worker の統合テストには `--log-level warn` を使います。actionlint と Pagefind の設定ファイルは、Git の管理対象外でも実行直前に検査します。

ソースコードやテストでは、`biome-ignore`、`svelte-ignore`、`@ts-ignore`、`@ts-expect-error`、`@ts-nocheck` などの抑制コメントを禁止しています。

`.sh` と `.bash` ファイルや、GitHub Actions の `bash` と `sh` のステップでは、`# shellcheck disable=...` も禁止しています。`# shellcheck shell=bash` や `# shellcheck enable=...` は使えます。

型検査を有効にする `@ts-check` は使えます。Markdown の記事やドキュメント、テスト用の文字列、表示用のヒアドキュメントには抑制コメントの記述例を載せられます。ヒアドキュメントをシェルや Node.js に実行させる場合や、`GITHUB_ENV` に書き込む場合は、その内容も検査します。

[テンプレート](.github/pull_request_template.md)に沿って、変更内容と理由、確認結果を PR の本文に記載してください。

PR を送ったら、GitHub Actions の結果を確認してください。マージするには、最新の `main` を取り込んだ状態で必須チェックをすべて通す必要があります。

Cloudflare へのデプロイ後は、日英の主要ページや RSS などが正常に応答するかを[自動で確認します](.github/workflows/production-smoke.yml)。

## 記事や Bits の原稿を書く

| 下書き | コマンドの例 | 作成されるファイル |
| --- | --- | --- |
| 記事 | `pnpm new-post go-errors` | `src/content/posts/go-errors.md` |
| Bits（あたらしいインターネッツ） | `pnpm new-bit go-errors-join` | `src/content/bits/go-errors-join.md` |

- Bits のファイル名には英小文字と数字を使い、単語をハイフンでつなぎます。`en` と `index` は使えません。ファイル名を変えるときも英訳を作るときも、`bitId` は維持してください。
- Bits は 1 ファイルに 1 スレッドを書き、投稿の間に `<!-- thread -->` だけの行を置きます。
- [英訳](docs/languages.md)は原文と同じファイル名で `src/content/posts/en/` または `src/content/bits/en/` に置きます。翻訳中は `lang: en` と `draft: true` を指定します。
- GitHub カードは `::github{repo="owner/repo"}` と単独の行に書きます。`:::note` などの注意書きは `:::` だけの行で閉じます。

下書きの表示は `pnpm dev` で、Markdown の構文は `pnpm check:markdown --include-drafts` で確認できます。公開前に執筆用の HTML コメントを削除し、`draft: false` にします。

## 変更内容に応じた動作確認

| 対象 | 確認方法 |
| --- | --- |
| GitHub Actions | リポジトリのルートで `command -v shellcheck && actionlint` を実行してください。CI では ShellCheck を必須とし、すべてのワークフローと `run` 内のシェルスクリプトを検査します。 |
| 公開対象の原稿 | `pnpm check:markdown` で Markdown の構文を検査します。 |
| サイト内検索 | `pnpm build` で検索用の索引を作成し、`pnpm preview` で検索を試します。 |
| ページの表示と操作 | 既定の代替画像でビルドし、`pnpm test:ui` で Chromium と WebKit の両方をテストします。 |
| [Playlists の試聴や曲名の表示](docs/playlists.md#verification) | ビルド後に `PLAYLIST_TESTS=full pnpm test:ui --grep playlist` を実行します。 |
| [Bits のリアクション API](docs/bits-reactions.md#local-development) | `pnpm check:worker` で型を確認し、`pnpm test:worker` で一時的な D1 データベースを使ってテストします。サイトのビルドは不要です。 |

ローカルで `pnpm test:ui` を実行すると、テストの前に Playwright が必要な Chromium と WebKit を確認し、不足分だけをダウンロードします。初回や Playwright の更新後は、数百 MB のダウンロードが発生することがあります。

ブラウザを自分で管理する場合は `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 pnpm test:ui` で自動取得を省略できます。CI では Playwright のコンテナに同梱されたブラウザを使います。

ブラウザでリアクションを試す場合は、`draft: false` にした日本語の Bits 原稿を用意し、次の順に実行してください。

```sh
PUBLIC_BITS_REACTIONS=true pnpm build
pnpm dev:worker
```

起動時に表示された HTTPS の URL で `/bits/` を開きます。`pnpm preview` では Worker は起動しません。

[記事の図解](docs/diagrams.md)、[SNS で共有するときの画像](docs/site-assets.md#article-cards)、[関連記事と人気記事](docs/post-discovery.md)の仕様と確認方法は各ガイドにまとめています。

## ライセンス

PR で送っていただいた変更は、[変更対象のファイルと同じライセンス](README.md#ライセンス)で提供されたものとみなします。
