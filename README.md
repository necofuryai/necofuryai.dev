# [necofuryai.dev](https://necofuryai.dev/)

necofuryai の技術ブログです。日々の開発で得た知見や技術メモを公開しています。

## 記事の誤り報告と修正提案

技術的な誤りや誤字脱字、リンク切れに気づいたら、[記事の誤り報告フォーム](https://github.com/necofuryai/necofuryai.dev/issues/new?template=01-article-correction.yml)からお知らせください。

[記事の原稿](src/content/posts/)への Pull Request も歓迎します。誤字脱字などの小さな修正なら、事前に Issue を立てる必要はありません。
開発環境の準備や提出前の確認事項は [CONTRIBUTING.md](CONTRIBUTING.md) をご覧ください。

## 技術スタック

[Astro](https://astro.build)、[Tailwind CSS](https://tailwindcss.com)、[Svelte](https://svelte.dev) でサイトを構築し、Cloudflare Workers Static Assets で配信しています。全文検索には [Pagefind](https://pagefind.app/) を使っています。

アクセス解析については[プライバシーポリシー](https://necofuryai.dev/privacy/)をご覧ください。

## ライセンス

| 対象 | ライセンス |
| --- | --- |
| 記事などのコンテンツ (`src/content/` 以下) | [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) |
| ソースコード (`.claude/skills/` を除く) | [MIT License](LICENSE) |
| `.claude/skills/` 以下のスキルと参照資料 ([上流からの改変](.claude/skills/README.md#上流からの改変点)を含む) | [Apache License 2.0](.claude/skills/LICENSE) |

バナーとアバターのイラストは[こでびる](https://x.com/kodebiru2)様の作品です。このリポジトリには含まれておらず、上記のいずれのライセンスも適用されません。

## Credits

Built on [fuwari](https://github.com/saicaca/fuwari) by [saicaca](https://github.com/saicaca) (MIT License), imported at commit `6d39b0d`.

The Claude Code skills in `.claude/skills/` are vendored from [cloudflare/skills](https://github.com/cloudflare/skills) by Cloudflare (Apache License 2.0).
