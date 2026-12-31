# [necofuryai.dev](https://necofuryai.dev/)

necofuryai の技術ブログです。日々の開発で得た知見や技術メモを公開しています。

## 記事の修正を提案する

技術的な誤りや誤字脱字、リンク切れに気づいたら、記事末尾の「GitHub で修正を提案する」から原稿を編集し、Pull Request を送ってください。事前に Issue を立てる必要はありません。

修正の手順やサイトの不具合の報告先は [CONTRIBUTING.md](CONTRIBUTING.md) をご覧ください。

## 技術スタック

[Astro](https://astro.build)、[Tailwind CSS](https://tailwindcss.com)、[Svelte](https://svelte.dev) でサイトを構築し、Cloudflare Workers Static Assets で配信しています。全文検索には [Pagefind](https://pagefind.app/) を使っています。

記事や Bits にはログインせずに絵文字のスタンプを付けられます。コメントを受け付けている記事や Bits では、詳細ページから GitHub Discussions に移動できます。スタンプの集計とコメントの設定方法は[コメントとリアクション](docs/bits-reactions.md)をご覧ください。

アクセス解析やコメントに関する情報の取り扱いは[プライバシーポリシー](https://necofuryai.dev/privacy/)に記載しています。

## ライセンス

| 対象 | ライセンス |
| --- | --- |
| 記事などのコンテンツ (`src/content/` 以下) | [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) |
| ソースコード (`.claude/skills/` を除く) | [MIT License](LICENSE) |
| `.claude/skills/` 以下のスキルと参照資料 | [Apache License 2.0](.claude/skills/LICENSE) |

バナーとアバターのイラストは[こでびる](https://x.com/kodebiru2)様の作品です。このリポジトリには含まれておらず、上記のいずれのライセンスも適用されません。

## Credits

Built on [Fuwari](https://github.com/saicaca/fuwari) by [saicaca](https://github.com/saicaca) (MIT License), imported at commit `6d39b0d`.

Thanks to [CuteLeaf](https://github.com/CuteLeaf) for [Firefly](https://github.com/CuteLeaf/Firefly). The theme inspired this site's component structure and the following features.

- The playlist preview controls and animated stars on the banner
- The floating table of contents, focus mode, [code tabs](CONTRIBUTING.md#コード例をタブで切り替える), and [article series navigation](CONTRIBUTING.md#記事をシリーズにまとめる)
- [Numbered steps](CONTRIBUTING.md#手順を番号付きで示す) and [timelines](CONTRIBUTING.md#出来事を時系列で示す) in Markdown
- [Scrollable Markdown tables](CONTRIBUTING.md#表で値を比較する)
- [Image captions](CONTRIBUTING.md#画像にキャプションを付ける) and [responsive image grids](CONTRIBUTING.md#画像をグリッドに並べる)
- [Mermaid diagrams rendered at build time](CONTRIBUTING.md#mermaid-で図を描く)
- [Fetching GitHub card metadata at build time](CONTRIBUTING.md#github-リポジトリをカードで紹介する)
- [Pinned Bits](CONTRIBUTING.md#bits-を一覧の先頭に固定する) and the latest Bits on the home page

The Claude Code skills in `.claude/skills/` are vendored from [cloudflare/skills](https://github.com/cloudflare/skills) by Cloudflare (Apache License 2.0).
