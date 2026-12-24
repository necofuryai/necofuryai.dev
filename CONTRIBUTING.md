# 記事の誤り報告と修正提案

記事の誤りに気づいたら、[記事の誤り報告フォーム](https://github.com/necofuryai/necofuryai.dev/issues/new?template=01-article-correction.yml)から記事の URL、該当箇所、誤りの内容をお知らせください。修正案や出典は任意です。

ページの表示が崩れたり、ボタンが反応しなかったりする場合は、[サイトの不具合報告フォーム](https://github.com/necofuryai/necofuryai.dev/issues/new?template=02-site-issue.yml)をご利用ください。

## Pull Request を送る

小さな修正なら、Issue を立てずに Pull Request（PR）を送れます。[記事の原稿](src/content/posts/)は GitHub 上で直接編集できます。

誤字脱字やリンク切れなど、**記事の軽微な修正だけならローカルでの確認は不要です。** PR を送った後に GitHub Actions（CI）の結果を確認してください。

マージには、最新の `main` を取り込んで必須チェックをすべて通過する必要があります。マージ後は Cloudflare のデプロイが成功すると、[本番環境のスモークテスト](.github/workflows/production-smoke.yml)で主要な URL の応答を確認します。

機能追加やデザイン変更など、大きな変更を提案する場合は、作業を始める前に [Issue](https://github.com/necofuryai/necofuryai.dev/issues) でご相談ください。

## ローカルで確認する

記事の軽微な修正以外では、PR を送る前に次のコマンドが成功することを確認してください。
Node.js 22.23.4 以上と、[package.json](package.json) の `packageManager` で指定したバージョンの pnpm が必要です。

```sh
pnpm install
pnpm check
pnpm build
```

コードを変更した場合は、`pnpm exec biome ci .` も実行してください。
手元で表示を確認するには、`pnpm dev` で開発サーバーを起動します。

### Chromium と WebKit で動作を確認する

初回と Playwright の更新後は、`pnpm exec playwright install chromium webkit` でテスト用のブラウザを用意します。
UI テストではプレースホルダー画像を使ってサイトをビルドしてください。Playwright がプレビューサーバーを起動し、両方のブラウザでページの表示と操作を確認します。RSS、サイトマップ、記事の公開範囲など、配信ファイルの検査は Chromium で一度だけ実行します。

```sh
pnpm build
pnpm test:ui
```

失敗したテストを再現するときは、`pnpm test:ui --project=desktop` で Chromium、`pnpm test:ui --project=webkit` で WebKit に絞れます。CI では一度ビルドしたサイトを両ブラウザで並列にテストします。`CI OK` には両方の成功が必要です。

Playlists の表示と試聴の開始・曲の切り替え・停止は両ブラウザで、モバイルでの言語切り替えとページ再訪は Chromium で確認します。

Playlists を変更したときは、ビルド後に次のコマンドで両ブラウザの詳細テストも実行できます。曲名の翻訳、キーボード操作、通信エラーからの復帰なども確認します。

```sh
PLAYLIST_TESTS=full pnpm test:ui --grep playlist
```

### Bits（あたらしいインターネッツ）の原稿を作る

`pnpm new-bit go-errors-join` を実行すると、`src/content/bits/go-errors-join.md` に下書きができます。ファイル名は拡張子を付けず、英小文字と数字をハイフンでつないで指定します。`en` と `index` は予約語です。既存の原稿は上書きしません。

タイトルと公開日時を調整し、必要に応じてタグを追加します。`published` の初期値は UTC です。日本時間で書く場合は `2026-12-23T10:30:00+09:00` のように時差を付けてください。自動生成された `bitId` は、ファイル名を変えても維持してください。

1ファイルが1つのスレッドです。続きがある場合は、本文の間に `<!-- thread -->` だけの行を置きます。

```markdown
最初のメモです。

<!-- thread -->

ここから続きです。
```

区切りを本文の先頭や末尾に置いたり、連続させたりすると、公開用のビルドが失敗します。コード例や数式の中の区切りは本文の一部として扱います。

英訳は原文を `src/content/bits/en/` に同名でコピーし、`draft: true` と `lang: en` を設定してからタイトルと本文を訳します。原文の `bitId` をそのまま使います。[日英の原稿の対応規則](docs/languages.md#bits)も参照してください。

原稿は `pnpm dev` で確認できます。トップページの「Bits」から一覧を開き、タイトルを選ぶとスレッドの全文が表示されます。公開するときは `draft: false` にします。日本語版の URL は `/bits/go-errors-join/`、英語版は `/en/bits/go-errors-join/` です。

一覧ではタグを複数選ぶと「いずれかを含む」と「すべてを含む」を切り替えられます。絞り込みや並び順は URL に残ります。たとえば `/bits/?tag=Go&tag=AWS&match=all&sort=oldest` では、Go と AWS の両方を含む投稿を古い順に表示します。

「共有」ボタンからは、一覧の絞り込み条件を含まない個別ページの URL を共有できます。英訳が未公開の場合は、英語ページからも日本語の原文を共有します。下書きには共有ボタンを表示しません。

公開したスレッドは、全文が1件の項目として通常記事と同じ RSS に入ります。検索では個別ページのタイトルと本文が対象です。英語の RSS と検索結果には、英訳を公開した投稿だけが含まれます。検索の動作は `pnpm build` の後に `pnpm preview` で確認してください。

### Bits のリアクションを検証する

`pnpm check:worker` で Wrangler の設定から型を生成し、Worker の型を検査します。`pnpm test:worker` は一時ディレクトリの D1 とテスト用の投稿データを使うため、公開原稿がなくても実行できます。

手元の原稿でスタンプを試すには、`draft: false` の日本語原稿を用意し、次のコマンドを順に実行します。

```sh
PUBLIC_BITS_REACTIONS=true pnpm build
pnpm dev:worker
```

Wrangler がローカル D1 にマイグレーションを適用し、自己署名証明書を使って HTTPS で配信します。起動時に表示された URL の `/bits/` を開いてください。原稿を変更したら再ビルドし、Worker を再起動します。

一覧や個別ページで「リアクションを追加」を押すと、7種類のスタンプから選べます。付けたスタンプにはチェックマークが付き、もう一度押すと取り消せます。日英で件数は共通です。「リアクションの多い順」（`?sort=popular`）では、タグで絞り込んだ投稿全体を対象に、👎 を含む全スタンプの合計で並べ替えます。

通常のビルドではリアクションは無効です。`pnpm preview` は静的ページの確認用で、Worker は起動しません。API の仕様、Cookie の扱い、本番で有効にする前の確認事項は [Bits reactions](docs/bits-reactions.md) を参照してください。

### Markdown の構文を確認する

`pnpm check:markdown` で公開対象の記事、Bits、About・Privacy の原稿を検査できます。執筆中の下書きも確認する場合は `pnpm check:markdown --include-drafts` を実行してください。どちらも原稿を書き換えません。

- GitHub カードは `::github{repo="owner/repo"}` と単独の行に書きます。コロンを3つにすると、後続の本文がカードに取り込まれて表示されないことがあります。
- 注意書きには `note`、`tip`、`important`、`warning`、`caution` が使えます。`:::note` で始めたら、本文の後に `:::` だけの行を置きます。コードブロックと数式ブロックの閉じ忘れも検査します。
- 日英ともに公開する記事では、GitHub カードの参照先、注意書きの種類、図解の ID ごとに個数を照合します。順序や見出しの文言は変えられます。

エラーがあると CI の `pnpm test:unit` も失敗します。太字の `**` が本文に残っている可能性がある場合は警告だけを出します。たとえば、`**注記：**手順` は `**注記**：手順` と書くと「注記」が太字になります。

### 記事に図解を入れる

GitHub Actions の実行時間シミュレーターを表示するには、Markdown 本文の挿入したい位置に次の1行を書きます。英訳でも同じ記法を使います。

```markdown
::diagram{id="pipeline-timeline"}
```

読者は実行方式を切り替え、Build、Test、Lint の所要時間をそれぞれ1〜10分で調整できます。Test は常に Build の完了を待ちます。並列実行では Lint と Build が同時に始まります。試算はブラウザ内で完結し、GitHub Actions の実行や API 呼び出しは発生しません。

JavaScript を使えない環境では要約を表示します。RSS には要約と記事へのリンクが入ります。新しい図解の追加方法は[図解の実装ガイド](docs/diagrams.md)を参照してください。

### 記事を共有したときの画像を確認する

`pnpm build` を実行すると、記事のタイトル、カテゴリ、公開日、サイト名を載せた 1200 × 630 px の PNG が `dist/post-cards/` に生成されます。専用の設定は不要です。英訳を公開すると英語版の画像も生成されます。未訳の記事は英語ページでも日本語版の画像を使います。

Bits の画像は `dist/bit-cards/` に生成されます。カテゴリ欄には「あたらしいインターネッツ」または「Bits」が入り、公開日は一覧と同じ日本時間で表示されます。

原稿の `image` が相対パスの場合、記事には指定したカバーを表示し、SNS には自動生成した画像を使います。`image` が `https://`、`http://`、`/` のいずれかで始まる場合は、SNS でもその画像を使います。

共有画像の URL は記事の HTML の `og:image` で確認できます。生成画像のファイル名はタイトルなどを変更すると変わります。長いタイトルは画像内で折り返し、収まらない場合は末尾を省略します。代替テキストにはタイトル全体を残します。

### 関連記事と人気記事を確認する

記事末尾の関連記事は原稿の `tags` と `category` から自動で選びます。共通点のある公開記事がなければ、見出しも表示しません。

閲覧数と人気記事は、本番ビルド時に取得した Google アナリティクス 4 の集計値を使います。ローカルや PR での確認に認証情報は不要です。表示条件や並び順は[関連記事と人気記事の仕様（英語）](docs/post-discovery.md)を参照してください。

## ライセンス

PR で送っていただいた変更は、[変更対象のファイルと同じライセンス](README.md#ライセンス)で提供されたものとみなします。
