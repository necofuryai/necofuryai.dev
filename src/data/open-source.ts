import type { Locale } from "@i18n/translation";

export type ContributionStatus =
	| { state: "submitted" | "merged" }
	| {
			state: "released";
			version: string;
			url: string;
			message: Record<Locale, { before: string; after: string }>;
	  };

export interface OpenSourceContribution {
	project: string;
	title: Record<Locale, string>;
	url: string;
	status: ContributionStatus;
	summary: Record<Locale, string>;
	related?: { label: Record<Locale, string>; url: string }[];
}

export const openSourceContributions = [
	{
		project: "Zed extensions",
		title: {
			ja: "Zed 拡張機能「Genko」の登録申請",
			en: "Genko for Zed",
		},
		url: "https://github.com/zed-industries/extensions/pull/8385",
		status: { state: "submitted" },
		summary: {
			ja: "日本語で小説を書くために開発した「Genko」を Zed の拡張機能レジストリに登録する PR を出しました。Zed Preview でファイルの認識、シンタックスハイライト、見出しの一覧表示、日本語の括弧の補完、文字数のカウントを確認しました。",
			en: "I submitted Genko, an extension for writing fiction in Japanese, to Zed’s extension registry. I tested file recognition, syntax highlighting, the heading outline, Japanese bracket completion, and character counts in Zed Preview.",
		},
	},
	{
		project: "Cloudflare Skills",
		title: {
			ja: "OpenTelemetry のドキュメントへのリンクを修正",
			en: "Fixing OpenTelemetry documentation links",
		},
		url: "https://github.com/cloudflare/skills/pull/220",
		status: {
			state: "released",
			message: {
				ja: {
					before: "Cloudflare 公式プラグイン ",
					after: " でリリースされました。",
				},
				en: {
					before: "Included in version ",
					after: " of the official Cloudflare plugin.",
				},
			},
			version: "1.0.3",
			url: "https://github.com/cloudflare/skills/pull/254",
		},
		summary: {
			ja: "AI エージェント向けのリンク 10 件を HTML 版から Markdown 版に差し替え、Workers 向けの設定ガイドへのリンクも追加しました。リポジトリ内で参照している index.md の URL を調べ、重複を除く全 748 件で Markdown が返ることを確認しました。",
			en: "I corrected ten links that directed AI agents to HTML pages instead of Markdown. I also added links to the Workers-specific setup guide and verified that all 748 distinct index.md URLs in the repository returned Markdown.",
		},
	},
	{
		project: "Biome",
		title: {
			ja: "useAnchorContent がリンクを空と誤判定する不具合を修正",
			en: "Fixing false positives in useAnchorContent",
		},
		url: "https://github.com/biomejs/biome/pull/11876",
		status: {
			state: "released",
			message: {
				ja: { before: "Biome ", after: " でリリースされました。" },
				en: { before: "This fix shipped in Biome ", after: "." },
			},
			version: "2.6.12",
			url: "https://github.com/biomejs/biome/releases/tag/@biomejs%2Fbiome@2.6.12",
		},
		summary: {
			ja: "Astro、Vue、Svelte で起きる誤検知を Issue で報告し、修正用の PR を出しました。閉じタグを明示したカスタムコンポーネントもリンクの内容として扱うようにしました。Astro の Image は子要素を描画しないため、alt などの属性からアクセシブルな名前を判定します。",
			en: "I reported and fixed a bug in Biome’s useAnchorContent rule for Astro, Vue, and Svelte. The rule now counts custom components with explicit closing tags as link content. Since Astro’s Image component ignores its children, the rule checks attributes such as alt for an accessible name.",
		},
		related: [
			{
				label: {
					ja: "Issue #11872",
					en: "Bug report #11872",
				},
				url: "https://github.com/biomejs/biome/issues/11872",
			},
		],
	},
	{
		project: "mise",
		title: {
			ja: "キャッシュを削除するとツールのファイルまで消える不具合を報告",
			en: "Investigating file loss during cache pruning",
		},
		url: "https://github.com/jdx/mise/discussions/13420",
		status: {
			state: "released",
			message: {
				ja: { before: "どちらの不具合も ", after: " で修正されました。" },
				en: { before: "Both issues were fixed in ", after: "." },
			},
			version: "v2026.9.13",
			url: "https://github.com/jdx/mise/releases/tag/v2026.9.13",
		},
		summary: {
			ja: "インストール済みのツールからファイルが消えた経緯を GitHub Discussions で報告しました。メンテナーの調査で、キャッシュの削除処理がシンボリックリンクをたどり、キャッシュ外のファイルまで削除していたことが分かりました。キャッシュの削除を無効にする設定が、手動で実行したときに無視される不具合も見つけました。",
			en: "I documented a case where files disappeared from an installed tool, helping the maintainer trace the cause to cache pruning that followed symlinks outside the cache. I also identified a second bug where manual pruning ignored the setting intended to disable it.",
		},
		related: [
			{
				label: {
					ja: "メンテナーの PR #13424",
					en: "Maintainer’s fix #13424",
				},
				url: "https://github.com/jdx/mise/pull/13424",
			},
		],
	},
	{
		project: "Claude Code Action",
		title: {
			ja: "Bun のキャッシュ保存で不要なリトライを解消",
			en: "Preventing unnecessary Bun cache retries",
		},
		url: "https://github.com/anthropics/claude-code-action/pull/1580",
		status: {
			state: "released",
			message: {
				ja: { before: "", after: " でリリースされました。" },
				en: { before: "Released in ", after: "." },
			},
			version: "v1.0.188",
			url: "https://github.com/anthropics/claude-code-action/releases/tag/v1.0.188",
		},
		summary: {
			ja: "キャッシュの保存に繰り返し失敗する問題に対応するため、別のコントリビューターの PR を引き継ぎました。変更を main にリベースし、不要なリトライがなくなったことを確認しました。workflow_run で起動するワークフローでも、関連する不具合を見つけて報告しました。",
			en: "I picked up another contributor’s fix for repeated cache save failures, rebased it onto the main branch, and verified that it eliminated the retries. I also documented a related failure in workflows triggered by workflow_run.",
		},
		related: [
			{
				label: {
					ja: "元の PR #1259",
					en: "Original fix #1259",
				},
				url: "https://github.com/anthropics/claude-code-action/pull/1259",
			},
			{
				label: {
					ja: "Issue #1252",
					en: "Issue #1252",
				},
				url: "https://github.com/anthropics/claude-code-action/issues/1252",
			},
		],
	},
] satisfies OpenSourceContribution[];
