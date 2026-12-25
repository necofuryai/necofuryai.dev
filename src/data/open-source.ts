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
			ja: "Zed 向け拡張機能「Genko」",
			en: "Genko for Zed",
		},
		url: "https://github.com/zed-industries/extensions/pull/8385",
		status: { state: "submitted" },
		summary: {
			ja: "日本語で小説を書くための拡張機能「Genko」を Zed の拡張機能レジストリに登録するため、プルリクエストを送りました。Zed Preview でファイルの認識、シンタックスハイライト、見出しの一覧表示、日本語の括弧の補完、文字数の集計を確認しました。",
			en: "I submitted Genko, an extension for writing fiction in Japanese, to Zed’s extension registry. I tested file recognition, syntax highlighting, the heading outline, Japanese bracket completion, and character counts in Zed Preview.",
		},
	},
	{
		project: "Cloudflare Skills",
		title: {
			ja: "OpenTelemetry のドキュメントへのリンク修正",
			en: "Fixing OpenTelemetry documentation links",
		},
		url: "https://github.com/cloudflare/skills/pull/220",
		status: {
			state: "released",
			message: {
				ja: {
					before: "この修正は公式プラグイン ",
					after: " に含まれています。",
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
			ja: "AI エージェント向けのリンク10件が HTML 版を参照していたため、リンク先を Markdown 版に変更しました。Workers 向けの設定ガイドへのリンクも追加し、リポジトリ内で参照している index.md の URL 全748件（重複を除く）が Markdown を返すことを確認しました。",
			en: "I corrected ten links that directed AI agents to HTML pages instead of Markdown. I also added links to the Workers-specific setup guide and verified that all 748 distinct index.md URLs in the repository returned Markdown.",
		},
	},
	{
		project: "Biome",
		title: {
			ja: "useAnchorContent の誤検知の修正",
			en: "Fixing false positives in useAnchorContent",
		},
		url: "https://github.com/biomejs/biome/pull/11876",
		status: {
			state: "released",
			message: {
				ja: { before: "この修正は Biome ", after: " に含まれています。" },
				en: { before: "This fix shipped in Biome ", after: "." },
			},
			version: "2.6.12",
			url: "https://github.com/biomejs/biome/releases/tag/@biomejs%2Fbiome@2.6.12",
		},
		summary: {
			ja: "Astro、Vue、Svelte で、useAnchorContent が閉じタグを明示したカスタムコンポーネントをリンクの内容として認識しない不具合を報告し、修正しました。Astro の Image は子要素を描画しないため、alt などの属性からアクセシブルな名前を判定するようにしました。",
			en: "I reported and fixed a bug in Biome’s useAnchorContent rule for Astro, Vue, and Svelte. The rule now counts custom components with explicit closing tags as link content. Since Astro’s Image component ignores its children, the rule checks attributes such as alt for an accessible name.",
		},
		related: [
			{
				label: {
					ja: "不具合報告 #11872",
					en: "Bug report #11872",
				},
				url: "https://github.com/biomejs/biome/issues/11872",
			},
		],
	},
	{
		project: "mise",
		title: {
			ja: "キャッシュ削除時にファイルが消える不具合の調査",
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
			ja: "インストール済みのツールからファイルが消えた事例を報告しました。メンテナーが原因を調べたところ、キャッシュの削除処理がシンボリックリンクをたどり、キャッシュの外にあるファイルまで削除していました。手動で削除を実行すると、削除を無効にする設定が無視される不具合も見つけました。",
			en: "I documented a case where files disappeared from an installed tool, helping the maintainer trace the cause to cache pruning that followed symlinks outside the cache. I also identified a second bug where manual pruning ignored the setting intended to disable it.",
		},
		related: [
			{
				label: {
					ja: "メンテナーによる修正 #13424",
					en: "Maintainer’s fix #13424",
				},
				url: "https://github.com/jdx/mise/pull/13424",
			},
		],
	},
	{
		project: "Claude Code Action",
		title: {
			ja: "Bun のキャッシュ保存時の不要な再試行を防止",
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
			ja: "キャッシュの保存に繰り返し失敗する問題について、別のコントリビューターの修正を引き継ぎました。main ブランチにリベースし、再試行が発生しなくなることを確認しました。workflow_run で起動するワークフローでも関連する問題が起きることを報告しました。",
			en: "I picked up another contributor’s fix for repeated cache save failures, rebased it onto the main branch, and verified that it eliminated the retries. I also documented a related failure in workflows triggered by workflow_run.",
		},
		related: [
			{
				label: {
					ja: "元の修正 #1259",
					en: "Original fix #1259",
				},
				url: "https://github.com/anthropics/claude-code-action/pull/1259",
			},
			{
				label: {
					ja: "課題 #1252",
					en: "Issue #1252",
				},
				url: "https://github.com/anthropics/claude-code-action/issues/1252",
			},
		],
	},
] satisfies OpenSourceContribution[];
