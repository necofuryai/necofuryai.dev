# .claude/skills/

Claude Code のプロジェクトスコープのスキル。このリポジトリで作業するとき、Cloudflare Workers 関連のタスクで自動的に読み込まれる。

このサイトは Cloudflare Workers Static Assets にデプロイしており (`wrangler.jsonc`)、`_headers` によるヘッダー付与や `not_found_handling` / `html_handling` の挙動がサイトの表示に直結する。
これらのスキルは、その領域を扱うときに最新の Cloudflare ドキュメントを参照させるための指示書として置いている。

## 出典とライセンス

スキルと参照資料は [cloudflare/skills](https://github.com/cloudflare/skills) から取り込んでいる。
著作権は Cloudflare, Inc. に帰属し、Apache-2.0 の条件下で再配布している。
リポジトリ本体のライセンス (コードは MIT、`src/content/` 以下は CC BY-NC-SA 4.0) はこのディレクトリには適用されない。
Apache-2.0 第 4 条 (a) に従い、`cloudflare/skills` のルートにあるライセンスの写しを [`LICENSE`](LICENSE) に収めている。
この README を含め、このディレクトリに加えた変更も Apache-2.0 で提供する。

| `.claude/skills/` からの相対パス | `cloudflare/skills` のルートからの相対パス |
|---|---|
| `LICENSE` | `LICENSE` |
| `wrangler/SKILL.md` | `skills/wrangler/SKILL.md` |
| `wrangler/references/skill-feedback.md` | `skills/wrangler/references/skill-feedback.md` |
| `workers-best-practices/SKILL.md` | `skills/workers-best-practices/SKILL.md` |
| `workers-best-practices/references/configuration.md` | `skills/workers-best-practices/references/configuration.md` |
| `workers-best-practices/references/platform-apis.md` | `skills/workers-best-practices/references/platform-apis.md` |
| `workers-best-practices/references/runtime-patterns.md` | `skills/workers-best-practices/references/runtime-patterns.md` |
| `workers-best-practices/references/skill-feedback.md` | `skills/workers-best-practices/references/skill-feedback.md` |
| `workers-best-practices/references/static-assets/*.md` | `skills/cloudflare/references/static-assets/*.md` |
| `workers-best-practices/references/observability/*.md` | `skills/cloudflare/references/observability/*.md` |
| `workers-best-practices/references/tail-workers/*.md` | `skills/cloudflare/references/tail-workers/*.md` |

このサイトで使う `static-assets/` と `observability/` の資料は、配布元の `skills/cloudflare/references/` から `workers-best-practices/references/` にコピーしている。
[Observability](workers-best-practices/references/observability/README.md) から [Tail Workers](workers-best-practices/references/tail-workers/README.md) への相対リンクを維持するため、`tail-workers/` も同じ階層に置いている。

## このリポジトリでの変更点

配布元から取り込んだ 2 つの `SKILL.md` に加えた変更は、次の 3 点に限られる。
Apache-2.0 第 4 条 (b) に従い、どちらのファイルにも変更した旨を明記している (下記 3)。

1. `workers-best-practices/SKILL.md` の "References" 表に、同梱した `references/static-assets/` と `references/observability/` の 2 行を追記。
2. 両方の `SKILL.md` に、Wrangler の設定を確認するときは公式ドキュメントを参照するよう追記。
   このサイトは Cloudflare の Git 連携でデプロイしている。`wrangler` を `package.json` の依存関係に含めていないため、配布元の手順にある `node_modules/wrangler/config-schema.json` は手元にない。
   `wrangler/SKILL.md` では "Retrieve What the Task Needs" 表の "Edit config or add a binding" 行に、`workers-best-practices/SKILL.md` では "References" 表に続く "Use the installed Wrangler schema for config fields." の直後に注記を入れた。
   Cloudflare のスキルでは、リクエストで応答形式を指定できないエージェントでも Markdown 版を読めるように、ドキュメントの `…/index.md` に直接リンクしている。
   `workers-best-practices/SKILL.md` の注記に追加したリンクもこの形式に合わせた。`wrangler/SKILL.md` では同じ行にある既存のリンクをそのまま使っている。
3. 両 `SKILL.md` の frontmatter の直後に、necofuryai が変更した旨、`cloudflare/skills` でのファイルのパス、変更の概要、この節への参照を記した告知 (引用ブロック) を追加。
   frontmatter の `name` と `description` はスキルを読み込むかどうかの判定に使われるため、手を入れていない。
   告知は `**Modified by necofuryai:**` で始める。単体テスト `tests/unit/vendored-skills-notice.test.mjs` がこの文字列で告知の有無と位置を確かめる。

参照資料 (`references/` 以下) は配布元のファイルをそのまま同梱している。
`workers-best-practices/references/configuration.md` にも手元の設定スキーマを参照する指示があるが、先に読む `SKILL.md` に上記 2 の注記があるため、資料は変更していない。

Cloudflare はスキルごとに `references/skill-feedback.md` を用意している。`wrangler` と `workers-best-practices` の両方にこのファイルを同梱し、各 `SKILL.md` 末尾の "Skill feedback" 節から参照している。
スキルの説明に誤りや古い情報、記載漏れがあるとユーザーから指摘された場合は、まず Cloudflare に報告するかを尋ねる。報告を希望した場合は、Issue のタイトルと本文をユーザーに見せ、承認を得てから `cloudflare/skills` に公開 Issue として投稿する。

両 `SKILL.md` は既存のプロジェクトにも Cloudflare CLI (`cf`) 1.0 を推奨している。`cf-cli` スキルは同梱していない。
このリポジトリには `wrangler.jsonc` があり、`cloudflare.config.ts` がないため、引き続き `wrangler` スキルを使う。
`wrangler/SKILL.md` の指示どおり、`cf migrate` はユーザーの承認を得た場合にのみ実行する。

## Cloudflare の更新を取り込む手順

これらのスキルでは、API のシグネチャを直接書かずに参照先を案内しているため、記述が古くなりにくい。
更新を取り込むときは、まず同梱したファイルと `cloudflare/skills` の最新版を比較する。

```bash
pnpm diff-skills
```

差分の内容も確認するには `pnpm diff-skills --diff` を実行する。

2 つの `SKILL.md` はこのリポジトリで変更を加えているため、全文を比べると常に差分が出る。
そこで、前回取り込んだ時点の元ファイルの Git blob SHA を `scripts/cloudflare-skills-manifest.mjs` の `LOCALLY_MODIFIED` に記録し、配布元の最新版の SHA と比較している。

- **「改変」** と表示された場合、配布元のファイルは前回取り込んだ版と同じなので、対応は不要。
- **「更新」** と表示された場合、Cloudflare がファイルを更新しているため、次の手順で取り込む。

1. 「更新」の行で、`->` の左にある旧版と右にある新版の blob SHA を確認する。
2. それぞれの SHA を `gh api repos/cloudflare/skills/git/blobs/<SHA> -H "Accept: application/vnd.github.raw"` に指定して両方のファイルを取得し、Cloudflare が変更した箇所を確認する。
3. 新版に「このリポジトリでの変更点」のうち該当する変更を手作業で反映し、同梱ファイルを置き換える。冒頭の変更告知も忘れずに残す。
4. `LOCALLY_MODIFIED` に手順 1 の新版の SHA を記録する。

ファイルの取得後に SHA だけを調べ直すと、その間に Cloudflare が加えた変更を取り込んでいなくても、検査結果が「改変」になるおそれがある。
SHA を更新し忘れた場合は、PR の差分検査で「更新」と表示され、検査に失敗する。
このリポジトリで加えた変更が新版にも反映されているかは、PR のレビューで確認する。

`LICENSE` も検査対象で、配布元のライセンス本文が変わると「差分」と表示される。
更新で `.claude/skills/` 以下のファイルパスが変わった場合は、相対パスで参照している `.agents/skills/cloudflare-static-site/SKILL.md` のリンク先も確認する。

### 同梱したファイルに初めて変更を加える場合

1. `pnpm diff-skills` で対象ファイルが「一致」と表示されることを確認する。「差分」なら先に配布元の更新を取り込む。
2. 編集前に `git hash-object .claude/skills/<パス>` で blob SHA を求め、ファイルのパスとともに `LOCALLY_MODIFIED` に登録する。
3. ファイルの冒頭 (frontmatter があればその直後) に変更告知を追加し、変更内容を「このリポジトリでの変更点」に記録する。既に告知がある場合は概要を更新する。

### 差分検査の終了コード

`.github/workflows/skills-drift.yml` は次の終了コードで検査結果を判定する。

| コード | 意味 |
|---|---|
| 0 | 対応不要。すべてのファイルが「一致」または「改変」だった。 |
| 20 | 要対応。配布元での更新・削除・移動、未登録の差分、または手元のファイルの欠落を検出した。 |
| それ以外 | 検査に失敗した。配布元からのファイル取得などで例外を捕捉した場合は 2、読み込みエラーなどで Node.js が異常終了した場合は 1 など。 |

「要対応」を Node や Bash が使わない 20 にしているのは、壊れたスクリプトが Node の異常終了 (1) で落ちたときに「要対応」と取り違えないため。
`pnpm diff-skills` で差分が見つかると、pnpm は終了コード 20 の失敗として報告する。
スクリプトとワークフローの両側の分類は、`tests/unit/diff-cloudflare-skills.test.mjs` と `tests/unit/skills-drift-workflow.test.mjs` が通信なしで検査する。

スキルは手動で取り込んでいるため、自動では更新されない。ワークフローは毎週月曜に差分を確認し、対応が必要な場合は Issue に記録する。
このディレクトリを変更する PR でも同じ検査を実行する。`LOCALLY_MODIFIED` に登録していない変更がある場合や、登録した blob SHA が配布元の最新版と一致しない場合は検査に失敗する。
変更告知の有無は、すべての PR で実行する単体テスト (`pnpm test:unit`、必須チェック `CI OK` に含まれる) で検査する。
「このリポジトリでの変更点」に変更内容を記録したかどうかは、PR のレビューで確認する。
