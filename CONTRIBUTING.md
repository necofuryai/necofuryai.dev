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

`pnpm check` は Astro の警告とエラーで失敗します。ヒントだけなら成功します。コードや設定を変更した場合は、次の2つも実行してください。

```sh
node scripts/ci/check-suppressions.mjs
pnpm exec biome ci . --error-on-warnings
```

CI の `quality` チェックは、Biome の警告があると失敗します。ソースコードやテストに `biome-ignore`、`svelte-ignore`、`@ts-ignore`、`@ts-expect-error`、`@ts-nocheck` などの抑制コメントを書いた場合も同様です。

警告が表示されるように、Vite の `logLevel` は `"info"` に設定し、Pagefind には `--quiet`、Worker の統合テストには `--log-level warn` を使います。

`.sh` と `.bash` ファイルや、GitHub Actions の `bash` と `sh` のステップでは、`# shellcheck disable=...` も禁止しています。`# shellcheck shell=bash` や `# shellcheck enable=...` は使えます。

型検査を有効にする `@ts-check` は使えます。Markdown の記事やドキュメント、テスト用の文字列、ヒアドキュメントの本文には抑制コメントの記述例を載せられます。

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
- `:::note` などの注意書きは `:::` だけの行で閉じます。

下書きの表示は `pnpm dev` で、Markdown の構文は `pnpm check:markdown --include-drafts` で確認できます。公開前に執筆用の HTML コメントを削除し、`draft: false` にします。

### 記事と Bits のスタンプ

`pnpm new-post` は日本語原稿に `reactionId` を、`pnpm new-bit` は `bitId` を発行します。これらの UUID は原稿の移動や改名後も変更しません。別の記事に同じ ID を使うとビルドが失敗するため、原稿を複製するときは新しい ID を使います。

英訳では記事の `reactionId` を省略し、Bits の `bitId` は日本語版からコピーします。どちらも日本語版と英語版でスタンプを共有します。日本語原稿に `reactionId` のない記事にはスタンプ欄が表示されません。

### 記事や Bits から GitHub Discussions にリンクする

コメントを受け付ける場合は、`necofuryai/blog-comments` で対象の Discussion を開き、URL 末尾の番号を日本語原稿の frontmatter に書きます。たとえば、リンク先が `https://github.com/necofuryai/blog-comments/discussions/42` なら `discussionNumber: 42` と指定します。番号は1以上の整数です。省略するとリンクは表示されません。

記事1本または Bits の1スレッドにつき、1件の Discussion を使います。別の記事やスレッドに同じ番号を使わないでください。英語ページは英訳の有無にかかわらず日本語版と同じ Discussion にリンクするので、英訳には `discussionNumber` を書きません。

GitHub でのコメントと、サイト内で押すスタンプは独立しています。Bits の「リアクションの多い順」にはサイト内のスタンプだけを集計します。

### Bits を一覧の先頭に固定する

日本語原稿の frontmatter に `pinned: true` を指定すると、日英の Bits 一覧でスレッド全体を先頭に固定できます。固定を解除するには `pinned: false` に戻すか、項目を削除します。英訳での指定は不要です。

「新しい順」では、タグの条件に合う固定投稿を公開日時の新しい順に並べてから、ほかの投稿を表示します。固定投稿も1件として数え、後のページには繰り返しません。「古い順」と「リアクションの多い順」では選んだ順序を優先します。

ホームの「最新の Bits」には、固定の有無にかかわらず公開日時が新しい3件までを表示します。公開中の投稿がなければこの欄は表示されません。RSS の掲載順も公開日時のままです。

### 記事をシリーズにまとめる

日本語の原稿の frontmatter に `series` を追加します。たとえば「Go で作る HTTP サーバー」の第1回には、次のように書きます。

```yaml
series:
  id: go-http
  order: 1
  title: Go で作る HTTP サーバー
  titleEn: Building an HTTP server in Go
```

第2回以降は同じ `id` を使い、`order` を回ごとに変えます。英訳には `series` を書く必要はありません。

```yaml
series:
  id: go-http
  order: 2
```

- `id` には英小文字と数字を使い、単語をハイフンでつなぎます。この例ではシリーズの URL は `/series/go-http/` と `/en/series/go-http/` です。シリーズ名を変えるときも `id` は維持してください。
- `order` は1以上の整数です。公開日にかかわらず、この番号の昇順で並びます。第2回が下書きなら、第1回の「次の回」は公開済みの第3回に進みます。
- `title` と `titleEn` は公開中の日本語原稿のどれか1本に書けば、シリーズ全体で共有できます。英語名を省くと日本語名を使い、日本語名がなければ `id` を表示します。
- `pnpm check:markdown` で回番号の重複とシリーズ名の不一致を検出します。下書きも確認するには `--include-drafts` を付けます。

最初の1本を公開すると、記事一覧と Bits に「シリーズ」タブが表示されます。各記事の冒頭でシリーズの目次を開けます。本文直後の「前の回」「次の回」からは同じシリーズの記事に移動できます。ページ末尾のリンクからは従来どおり公開日順に記事をたどれます。

### GitHub リポジトリをカードで紹介する

公開リポジトリの所有者名とリポジトリ名を、次の例のように単独の行に書きます。

```markdown
::github{repo="withastro/astro"}
```

Workers Builds で `main` をビルドするときに、公開ページに載るカードの情報を [GitHub REST API](https://docs.github.com/en/rest/repos/repos#get-a-repository) から認証なしで取得します。同じリポジトリへの問い合わせは日英の記事や Bits を通じて1ビルドに最大1回です。説明、主要言語、スター数、フォーク数、ライセンスは取得時点の値です。読者のブラウザから GitHub に問い合わせることはありません。

開発サーバー、通常のローカルビルド、PR のプレビューではリンクだけを表示します。ローカルでメタデータも確認する場合は `SITE_ASSETS_SOURCE=placeholder GITHUB_CARDS_FETCH=1 pnpm build` を実行し、`pnpm preview` で開いてください。公開対象の原稿に書いたリポジトリ名を GitHub に送信します。RSS には常にリンクを載せます。

ビルド環境に `.astro/github-cards/` が残っていれば、取得後24時間はキャッシュを再利用します。通信障害や API の利用制限時は取得から7日未満のデータを使い、利用できるデータがなければリンクだけを表示します。GitHub が 404 または 410 を返した場合もリンクだけに戻します。

### コード例をタブで切り替える

同じ手順を複数のツールで示すときは、2つ以上のコードブロックを `:::code-group` と `:::` で囲みます。言語名の直後に空白を入れ、タブ名を `[ ]` で囲んでください。先頭のタブが最初に開きます。

````markdown
:::code-group

```sh [pnpm]
pnpm install
```

```sh [npm]
npm install
```

:::
````

同じグループ内ではタブ名を重複させず、説明文はグループの外に書きます。ファイル名や行の強調は `ts [TypeScript] title="main.ts" {2}` のようにタブ名の後に指定できます。英訳ではタブ名を翻訳できますが、コード例の数は原文とそろえてください。

タブにフォーカスを合わせると、左右の矢印キーで隣のタブに、Home と End で先頭と末尾のタブに移動できます。JavaScript が無効な場合や印刷時、RSS では、タブ名とコード例を原稿の順にすべて表示します。

### 表で値を比較する

記事や Bits では、通常の Markdown の表を使えます。見出しの下の行で、`:---` は左寄せ、`:---:` は中央寄せ、`---:` は右寄せを指定します。数値を右寄せにすると、桁数の違う値も比較しやすくなります。

```markdown
| 関数名 | リージョン | アーキテクチャ | メモリ |
| :--- | :--- | :---: | ---: |
| `getPublishedPosts` | ap-northeast-1 | arm64 | 256 MB |
| `getRelatedPosts` | us-east-1 | x86_64 | 128 MB |
```

本文の幅に収まらない表は、横にスクロールして読めます。キーボードでは Tab キーで表に移動し、左右の矢印キーでスクロールします。印刷時はセル内で文字を折り返し、RSS には通常の HTML の表を載せます。

### Mermaid で図を描く

記事や Bits にフロー図やシーケンス図を載せるには、コードブロックの言語名に `mermaid` を指定します。図はビルド時に生成されます。

````markdown
```mermaid
flowchart LR
    accTitle: 記事を公開するまで
    accDescr: 原稿のチェックに合格したら公開し、問題があれば修正して再確認します。
    A[原稿] --> B{チェック}
    B -->|合格| C[公開]
    B -->|要修正| A
```
````

`accTitle` は図の下に表示する見出し、`accDescr` は画像の代替テキストです。図を見なくても処理の流れがわかるように書いてください。英訳では図の数を原文とそろえ、見出しや説明、図中のラベルも翻訳します。

読者は「画像を拡大」で細部を確認し、「Mermaid のソース」を開いてコードをコピーできます。RSS には見出しと説明、記事へのリンク、ソースを載せます。`:::code-group` 内の `mermaid` はコード例として表示します。

公開前に `pnpm check:markdown --include-drafts` を実行してください。[描画エンジン](docs/diagrams.md#static-mermaid-diagrams)が構文を解釈できない場合や、生成した図に外部リンクや外部画像が残る場合は、ファイル名とコードブロックの開始行が表示されます。描画できない図はプレビューでソースだけが表示されます。リンクは図の外に書いてください。

### 手順を番号付きで示す

番号付きリストを `:::steps` と `:::` で囲むと、各手順の番号が丸で囲まれ、縦線でつながります。コードや補足の段落は、項目の本文が始まる位置まで字下げします。

````markdown
:::steps

1. **作業ディレクトリを初期化する**

   ```sh
   terraform init
   ```

2. **変更内容を確認する**

   ```sh
   terraform plan
   ```

:::
````

手順の中に `:::tip` などの注意書きを入れる場合は、外側のコロンを内側より多くします。

```markdown
::::steps

1. **変更内容を確認する**

   :::tip
   削除されるリソースがないか確認してください。
   :::

2. **レビューを依頼する**

::::
```

印刷時と RSS では通常の番号付きリストになります。英訳では手順の数を原文にそろえてください。`pnpm check:markdown` で閉じ忘れや空の項目、公開中の原文と英訳の項目数の違いを検出できます。

### 出来事を時系列で示す

箇条書きを `:::timeline` と `:::` で囲むと、出来事が点と縦線でつながります。時刻や日付は自由に書けます。項目の先頭で太字にすると、テーマカラーで強調されます。

```markdown
:::timeline

- **10:00** アラートを受信

  API のエラー率が上昇しました。

- **10:15** 原因を特定

  データベースの接続数が上限に達していました。

- **10:30** 復旧を確認

  エラー率が通常の水準に戻りました。

:::
```

表示順は原稿の順です。英訳では原文と同じ数の項目を書いてください。印刷時と RSS では通常の箇条書きになります。

### 画像にキャプションを付ける

画像を1枚だけ `:::figure[キャプション]` と `:::` で囲みます。`![...]` には画像の内容を伝える代替テキストを、`figure[...]` には図番号や本文を補足する説明を1行のプレーンテキストで書きます。

```markdown
:::figure[図1　GitHub Actions の実行結果]

![ビルドとテストの両方が成功した画面](./images/actions.png)

:::
```

キャプションが不要な画像には通常の Markdown 記法を使えます。画像は `src/` 以下に置き、原稿からの相対パスで参照してください。英訳では英語の原稿から見たパスを指定します。RSS には本文と同じ画像の公開 URL が入ります。

画像をクリックまたはタップすると拡大できます。キーボードでは Tab で「画像を拡大」に移動し、Enter で開きます。Esc で閉じると元のボタンに戻ります。

### 画像をグリッドに並べる

比較したい画像を `:::image-grid` と `:::` で囲みます。画像の間は空行を入れても、1行ずつ続けて書いてもかまいません。

```markdown
:::image-grid

![変更前の画面](./images/before.png)
![変更後の画面](./images/after.png)

:::
```

画像ごとにキャプションを付けるときは、外側のコロンを4個にして、内側に `:::figure` を書きます。キャプションのない画像も一緒に並べられます。

```markdown
::::image-grid

:::figure[変更前]
![縦に並んだ設定項目](./images/before.png)
:::

:::figure[変更後]
![2列に整理した設定項目](./images/after.png)
:::

::::
```

画像の縦横比を保ち、本文の幅と枚数に応じて1〜4列で表示します。印刷時は1列になり、RSS でも画像とキャプションが原稿の順に並びます。英訳ではグリッドごとの画像の枚数とキャプションの数を原文にそろえてください。`pnpm check:markdown` で閉じ忘れや画像以外の説明文がグリッド内に混ざっていないかを確認できます。

## 変更内容に応じた動作確認

| 対象 | 確認方法 |
| --- | --- |
| GitHub Actions | リポジトリのルートで `command -v shellcheck && actionlint` を実行してください。CI では ShellCheck を必須とし、すべてのワークフローと `run` 内のシェルスクリプトを検査します。 |
| 公開対象の原稿 | `pnpm check:markdown` で Markdown の構文を検査します。 |
| サイト内検索 | `pnpm build` で検索用の索引を作成し、`pnpm preview` で検索を試します。 |
| ページの表示と操作 | 既定の代替画像でビルドし、`pnpm test:ui` で Chromium と WebKit の両方をテストします。 |
| [Playlists の試聴や曲名の表示](docs/playlists.md#verification) | ビルド後に `PLAYLIST_TESTS=full pnpm test:ui --grep playlist` を実行します。 |
| [記事と Bits のスタンプ](docs/bits-reactions.md#local-development) | `pnpm check:worker` で型を検査し、`pnpm test:worker` で一時的なローカル D1 を使って取得・追加・取消と Bits の並べ替えを確認します。 |
| [コメント用のリンク](docs/bits-reactions.md#linking-a-discussion) | ビルド後の `pnpm test:ui` で、日英のリンク先を確認します。GitHub への書き込みや認証情報は不要です。 |

ローカルで `pnpm test:ui` を実行すると、テストの前に Playwright が必要な Chromium と WebKit を確認し、不足分だけをダウンロードします。初回や Playwright の更新後は、数百 MB のダウンロードが発生することがあります。

ブラウザを自分で管理する場合は `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 pnpm test:ui` で自動取得を省略できます。CI では Playwright のコンテナに同梱されたブラウザを使います。

ブラウザでスタンプを試す場合は、次の順に実行します。従来の環境変数 `PUBLIC_BITS_REACTIONS` で記事と Bits の両方を有効にします。

```sh
SITE_ASSETS_SOURCE=placeholder PUBLIC_BITS_REACTIONS=true pnpm build
pnpm dev:worker
```

起動時に表示された HTTPS の URL から公開記事か Bits を開きます。`pnpm preview` では Worker は起動しません。Playwright ではテスト用の応答を使います。

[記事の図解](docs/diagrams.md)、[SNS で共有するときの画像](docs/site-assets.md#article-cards)、[Core Web Vitals の計測](docs/core-web-vitals.md)、[関連記事と人気記事](docs/post-discovery.md)の仕様と確認方法は各ガイドにまとめています。

## ライセンス

PR で送っていただいた変更は、[変更対象のファイルと同じライセンス](README.md#ライセンス)で提供されたものとみなします。
