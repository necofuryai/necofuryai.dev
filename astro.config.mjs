import { randomUUID } from "node:crypto";
import { copyFile, readFile } from "node:fs/promises";
import { unified } from "@astrojs/markdown-remark";
import sitemap from "@astrojs/sitemap";
import svelte from "@astrojs/svelte";
import { pluginCollapsibleSections } from "@expressive-code/plugin-collapsible-sections";
import { pluginLineNumbers } from "@expressive-code/plugin-line-numbers";
import swup from "@swup/astro";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";
import expressiveCode from "astro-expressive-code";
import icon from "astro-icon";
import rehypeAutolinkHeadings from "rehype-autolink-headings";
import rehypeComponents from "rehype-components"; /* Render the custom directive content */
import rehypeKatex from "rehype-katex";
import rehypeSlug from "rehype-slug";
import remarkGithubAdmonitionsToDirectives, {
	GithubAlertType,
} from "remark-github-admonitions-to-directives";
import remarkMath from "remark-math";
import remarkSectionize from "remark-sectionize";
import { reactionDefines } from "./scripts/reaction-defines.mjs";
import { expressiveCodeConfig, siteConfig } from "./src/config.ts";
import { SPONSORED_LINK_DOMAINS } from "./src/constants/sponsored-domains.mjs";
import { pluginCustomCopyButton } from "./src/plugins/expressive-code/custom-copy-button.js";
import { pluginLanguageBadge } from "./src/plugins/expressive-code/language-badge.ts";
import { rehypeBitAnchors } from "./src/plugins/rehype-bit-anchors.js";
import { AdmonitionComponent } from "./src/plugins/rehype-component-admonition.mjs";
import { rehypeFeedImages } from "./src/plugins/rehype-feed-images.mjs";
import { rehypeKatexStyles } from "./src/plugins/rehype-katex-styles.mjs";
import { rehypeSponsoredLinks } from "./src/plugins/rehype-sponsored-links.mjs";
import { rehypeTables } from "./src/plugins/rehype-tables.mjs";
import { remarkBitThread } from "./src/plugins/remark-bit-thread.js";
import {
	parseDirectiveNode,
	remarkBlockDirectives,
} from "./src/plugins/remark-directive-rehype.js";
import { remarkExcerpt } from "./src/plugins/remark-excerpt.js";
import { remarkMermaid } from "./src/plugins/remark-mermaid.mjs";
import { remarkReadingTime } from "./src/plugins/remark-reading-time.mjs";

// The English feed lists every published translation, excluding Japanese
// fallbacks. Reuse its permalinks when filtering the static sitemap.
const englishPosts = new Set();

// https://astro.build/config
export default defineConfig({
	site: "https://necofuryai.dev/",
	base: "/",
	i18n: {
		defaultLocale: siteConfig.lang,
		locales: ["ja", "en"],
		routing: { prefixDefaultLocale: false },
	},
	trailingSlash: "always",
	compressHTML: true,
	integrations: [
		swup({
			theme: false,
			animationClass: "transition-swup-", // see https://swup.js.org/options/#animationselector
			// the default value `transition-` cause transition delay
			// when the Tailwind class `transition-all` is used
			containers: ["main", "#toc"],
			// Links in Markdown may cross languages too. Swup leaves the
			// navbar, search and sidebar in place, so allow a full navigation.
			ignore: (url) => {
				const { pathname } = new URL(url, location.href);
				const english = pathname === "/en" || pathname.startsWith("/en/");
				return english !== (document.documentElement.lang === "en");
			},
			smoothScrolling: true,
			cache: true,
			preload: false,
			accessibility: true,
			updateHead: true,
			updateBodyClass: false,
			globalInstance: true,
		}),
		icon({
			include: {
				"material-symbols": ["*"],
				"fa6-brands": ["*"],
				"fa6-regular": ["*"],
				"fa6-solid": ["*"],
			},
		}),
		expressiveCode({
			themes: [expressiveCodeConfig.theme, expressiveCodeConfig.theme],
			plugins: [
				pluginCollapsibleSections(),
				pluginLineNumbers(),
				pluginLanguageBadge(),
				pluginCustomCopyButton(),
			],
			defaultProps: {
				wrap: true,
				overridesByLang: {
					shellsession: {
						showLineNumbers: false,
					},
				},
			},
			styleOverrides: {
				codeBackground: "var(--codeblock-bg)",
				borderRadius: "0.75rem",
				borderColor: "none",
				codeFontSize: "0.875rem",
				codeFontFamily:
					"'JetBrains Mono Variable', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace",
				codeLineHeight: "1.5rem",
				frames: {
					editorBackground: "var(--codeblock-bg)",
					terminalBackground: "var(--codeblock-bg)",
					terminalTitlebarBackground: "var(--codeblock-topbar-bg)",
					editorTabBarBackground: "var(--codeblock-topbar-bg)",
					editorActiveTabBackground: "none",
					editorActiveTabIndicatorBottomColor: "var(--primary)",
					editorActiveTabIndicatorTopColor: "none",
					editorTabBarBorderBottomColor: "var(--codeblock-topbar-bg)",
					terminalTitlebarBorderBottomColor: "none",
				},
				textMarkers: {
					delHue: 0,
					insHue: 180,
					markHue: 250,
				},
			},
			frames: {
				showCopyToClipboardButton: false,
			},
		}),
		svelte({
			// Svelte の設定は svelte.config.js ではなくここに置く。vite-plugin-svelte は
			// これらのオプションをインラインで受け取り、configFile: false でファイルの
			// 探索を止める (無いと astro dev / build / sync / check のたびに
			// "no Svelte config found" を出す)。
			configFile: false,
			// preprocess は指定しない。<script lang="ts"> は Svelte 5 が自前で扱い、
			// <style> は素の CSS だけなので vitePreprocess() の出番が無い。
			// <style lang="scss"> などを導入するときは preprocess: [vitePreprocess()] を戻す。
			// runes モードを自前のコンポーネントにだけ強制する。Svelte 5 は既定では
			// コンポーネント単位で rune を使っているかどうかを見てレガシーモードへ落ちるため、
			// rune を書いていないコンポーネントは暗黙に「トップレベルの let がリアクティブ」な
			// レガシー挙動のままになる。true に固定しておけば export let / $: / on:click といった
			// レガシー構文がコンパイルエラーになり、混在に気づかないまま戻ってしまうのを防げる。
			//
			// compilerOptions ではなく dynamicCompileOptions を使うのは、前者が node_modules 内の
			// Svelte コンポーネントまで巻き込むため。依存パッケージがどちらのモードで書かれているかは
			// こちらが決める話ではなく (Svelte 5 がモード混在を許しているのはライブラリが独立して
			// 移行できるようにするため)、レガシー構文の依存を 1 つ入れただけで node_modules を指す
			// エラーでビルドが落ちる。dynamicCompileOptions は dev / build 双方のコンパイル経路で
			// 適用されるので、自前コードへの強制力は compilerOptions と変わらない。
			//
			// vitePlugin: { ... } で包まないこと。インラインでは vitePlugin キーは警告だけで
			// 捨てられ、runes の強制が黙って失効する。
			dynamicCompileOptions({ filename }) {
				if (filename.includes("node_modules")) return;
				return { runes: true };
			},
		}),
		{
			name: "localized-pages",
			hooks: {
				// Astro special-cases only the root 404. Workers Static Assets
				// looks for the nearest 404.html when a URL is missing.
				"astro:build:done": async ({ dir }) => {
					await copyFile(
						new URL("en/404/index.html", dir),
						new URL("en/404.html", dir),
					);
					const feed = await readFile(new URL("en/rss.xml", dir), "utf8");
					englishPosts.clear();
					for (const [, href] of feed.matchAll(/<link>([^<]+)<\/link>/g)) {
						englishPosts.add(new URL(href).pathname);
					}
				},
			},
		},
		sitemap({
			i18n: { defaultLocale: siteConfig.lang, locales: { ja: "ja", en: "en" } },
			filter: (page) => {
				const { pathname } = new URL(page);
				// Keep the Bits index even when there are no translations yet.
				return (
					!/^\/en\/(posts|bits)\/.+/.test(pathname) ||
					englishPosts.has(pathname)
				);
			},
		}),
	],
	markdown: {
		// Keep the unified-based pipeline: the remark/rehype plugins below are
		// not compatible with the Rust-based default processor introduced in Astro 7.
		processor: unified({
			remarkPlugins: [
				remarkMath,
				remarkBlockDirectives,
				remarkBitThread,
				remarkReadingTime,
				remarkExcerpt,
				[
					remarkGithubAdmonitionsToDirectives,
					{
						// Directive names must match the rehypeComponents registration below.
						// The v2 default maps IMPORTANT -> info and CAUTION -> danger,
						// neither of which is registered there.
						mapping: {
							[GithubAlertType.NOTE]: "note",
							[GithubAlertType.TIP]: "tip",
							[GithubAlertType.IMPORTANT]: "important",
							[GithubAlertType.WARNING]: "warning",
							[GithubAlertType.CAUTION]: "caution",
						},
					},
				],
				remarkSectionize,
				// Astro caches rendered Markdown by serialized config, excluding
				// plugin functions. Invalidate old HTML even for unchanged manuscripts
				// when markup changes, including how numeric suffixes in times render.
				[
					parseDirectiveNode,
					{ githubCardFormat: 1, codeCopyFormat: 1, listFormat: 1 },
				],
				[remarkMermaid, { mermaidFormat: 1 }],
			],
			rehypePlugins: [
				[rehypeTables, { tableFormat: 1 }],
				rehypeKatex,
				[rehypeKatexStyles, { katexFormat: 1 }],
				rehypeSlug,
				rehypeBitAnchors,
				[rehypeFeedImages, { imageFormat: 3 }],
				[
					rehypeComponents,
					{
						components: {
							note: (x, y) => AdmonitionComponent(x, y, "note"),
							tip: (x, y) => AdmonitionComponent(x, y, "tip"),
							important: (x, y) => AdmonitionComponent(x, y, "important"),
							caution: (x, y) => AdmonitionComponent(x, y, "caution"),
							warning: (x, y) => AdmonitionComponent(x, y, "warning"),
						},
					},
				],
				[
					rehypeAutolinkHeadings,
					{
						behavior: "append",
						properties: {
							className: ["anchor"],
						},
						content: {
							type: "element",
							tagName: "span",
							properties: {
								className: ["anchor-icon"],
								"data-pagefind-ignore": true,
							},
							children: [
								{
									type: "text",
									value: "#",
								},
							],
						},
					},
				],
				[
					rehypeSponsoredLinks,
					{
						// Anchors to these hosts get rel="sponsored nofollow noopener"
						// at build time. The list is shared with the RSS feed renderer.
						domains: SPONSORED_LINK_DOMAINS,
					},
				],
			],
		}),
	},
	vite: {
		build: {
			// Keep small Fontsource subsets out of CSS so unicode-range can
			// defer their download. Leave other assets to Vite's default.
			assetsInlineLimit(filePath) {
				if (/[/\\]@fontsource(?:-variable)?[/\\].*\.woff2?$/i.test(filePath))
					return false;
			},
		},
		define: {
			// One value for every prerendered page, including both locales.
			"import.meta.env.SITE_BUILD_ID": JSON.stringify(randomUUID()),
			...reactionDefines(process.env),
		},
		// Astro's build default ("error") also quiets vite-plugin-svelte.
		logLevel: "info",
		plugins: [tailwindcss()],
	},
});
