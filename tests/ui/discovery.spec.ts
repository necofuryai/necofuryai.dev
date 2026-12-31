import { existsSync, readdirSync, readFileSync } from "node:fs";
import { parseFrontmatter } from "@astrojs/markdown-remark";
import { expect, type Page, test } from "@playwright/test";
import type { Root } from "mdast";
import sharp from "sharp";
import { visit } from "unist-util-visit";
import { parseMarkdown } from "../../scripts/markdown-source";
import { PAGE_SIZE } from "../../src/constants/constants";
import { renderFeedContent } from "../../src/utils/markdown/rss-content.mjs";
import {
	bits,
	bitsDirectory,
	bitUrl,
	cases,
	installments,
	type Locale,
	locales,
	posts,
	postUrl,
	SITE_ORIGIN,
	seriesIds,
} from "./routes";

// The preview serves the same files to both browsers. Use DOMParser on the
// original responses so hydration and Swup cannot mask publication mistakes.
function publishedUrls(locale: Locale) {
	return posts
		.filter((post) => post[locale])
		.map(({ slug }) => postUrl(slug, locale).href);
}

function publishedBitUrls(locale: Locale) {
	return bits
		.filter((bit) => bit[locale])
		.map(({ slug }) => bitUrl(slug, locale).href);
}

async function readXml(page: Page, path: string, root: string) {
	const response = await page.request.get(path, { maxRedirects: 0 });
	expect(response.status(), path).toBe(200);
	return page.evaluateHandle(
		({ xml, root, path }) => {
			const doc = new DOMParser().parseFromString(xml, "application/xml");
			if (
				doc.querySelector("parsererror") ||
				doc.documentElement.localName !== root
			) {
				throw new Error(`Expected valid <${root}> XML at ${path}`);
			}
			return doc;
		},
		{ xml: await response.text(), root, path },
	);
}

for (const locale of locales) {
	test(`RSS lists published posts and complete Bits threads newest first: ${locale}`, async ({
		page,
	}) => {
		const path = locale === "en" ? "/en/rss.xml" : "/rss.xml";
		const feed = await readXml(page, path, "rss");
		const { language, items } = await feed.evaluate((doc) => ({
			language: doc.querySelector("channel > language")?.textContent,
			items: Array.from(doc.querySelectorAll("channel > item"), (item) => {
				const html =
					item.getElementsByTagNameNS("*", "encoded")[0]?.textContent ?? "";
				const body = new DOMParser().parseFromString(html, "text/html");
				const link = item.querySelector("link")?.textContent;
				return {
					link,
					title: item.querySelector("title")?.textContent,
					date: item.querySelector("pubDate")?.textContent,
					heading: body.querySelector("h1,h2,h3,h4,h5,h6")?.textContent,
					bitBody: link?.includes("/bits/") ? html : undefined,
					images: Array.from(body.images, (img) => ({
						src: img.getAttribute("src"),
						alt: img.alt,
					})),
					examples: Array.from(body.querySelectorAll("code"), (code) =>
						code.textContent?.trim(),
					).filter((text) => text?.includes("<!-- thread -->")),
				};
			}),
		}));
		expect(language).toBe(locale);
		// Compare arrays so a duplicated item cannot disappear into a Set.
		expect(items.map((item) => item.link).sort()).toEqual(
			[...publishedUrls(locale), ...publishedBitUrls(locale)].sort(),
		);
		const dates = items.map((item) => Date.parse(item.date ?? ""));
		expect(dates).toEqual([...dates].sort((a, b) => b - a));
		const byLink = new Map(items.map((item) => [item.link, item]));
		// A relative path in the manuscript can have a different base from
		// the permalink. Compare the feed to Astro's final, published URLs.
		for (const { link, images } of items) {
			if (!link || !images.length) continue;
			const response = await page.request.get(new URL(link).pathname);
			expect(response.ok(), link).toBe(true);
			const publishedImages = await page.evaluate(
				({ html, link }) => {
					const doc = new DOMParser().parseFromString(html, "text/html");
					return Array.from(
						doc.querySelectorAll<HTMLImageElement>("main .custom-md img[src]"),
						(img) => ({
							src: new URL(img.getAttribute("src") ?? "", link).href,
							alt: img.alt,
						}),
					);
				},
				{ html: await response.text(), link },
			);
			for (const image of images)
				expect(publishedImages, link).toContainEqual(image);
		}
		for (const post of posts) {
			const source = post[locale];
			if (!source || !post.ja) continue;
			const url = postUrl(post.slug, locale).href;
			const item = byLink.get(url);
			expect(item?.title, url).toBe(source.title);
			expect(item?.date, url).toBe(post.ja.published.toUTCString());
			if (source.heading) expect(item?.heading, url).toBe(source.heading);
		}
		for (const bit of bits) {
			const source = bit[locale];
			if (!source || !bit.ja) continue;
			const url = bitUrl(bit.slug, locale);
			const item = byLink.get(url.href);
			expect(item?.title, url.href).toBe(source.title.trim());
			expect(item?.date, url.href).toBe(bit.ja.published.toUTCString());
			const original = await bitManuscript(bit.slug, "ja");
			const manuscript =
				locale === "en" ? await bitManuscript(bit.slug, locale) : original;
			expect(item?.examples, url.href).toEqual(manuscript.examples);
			const expected = [];
			if (original.promotion || manuscript.promotion) {
				if (locale === "en")
					expected.push(
						"<p>This post contains promotional referral links.</p>",
					);
				expected.push("<p>本記事はプロモーション (紹介リンク) を含みます</p>");
			}
			expected.push(
				renderFeedContent(manuscript.markdown, { locale, postUrl: url }),
			);
			expect(feedMarkup(item?.bitBody ?? ""), url.href).toBe(
				feedMarkup(expected.join("\n")),
			);
		}
	});
}

function feedMarkup(html: string) {
	return (
		html
			.trim()
			// Image URLs have already been checked against the rendered page.
			.replace(/(<img\s+src=")[^"]*"/g, '$1"')
			.replace(/<hr\s*\/?>/g, "<hr>")
			.replace(/>\s+</g, "><")
	);
}

test("sitemap lists all indexable trailing-slash pages and excludes 404 and drafts", async ({
	page,
}) => {
	const index = await readXml(page, "/sitemap-index.xml", "sitemapindex");
	const sitemaps = await index.evaluate((doc) =>
		Array.from(
			doc.querySelectorAll("sitemap > loc"),
			(loc) => loc.textContent ?? "",
		),
	);
	expect(sitemaps).toContain(`${SITE_ORIGIN}/sitemap-0.xml`);
	const locs: string[] = [];
	const alternates: string[] = [];
	for (const url of sitemaps) {
		const { origin, pathname } = new URL(url);
		expect(origin).toBe(SITE_ORIGIN);
		expect(pathname).toMatch(/^\/sitemap-\d+\.xml$/);
		const sitemap = await readXml(page, pathname, "urlset");
		const entries = await sitemap.evaluate((doc) => ({
			locs: Array.from(
				doc.querySelectorAll("url"),
				(url) => url.querySelector("loc")?.textContent ?? "",
			),
			alternates: Array.from(
				doc.querySelectorAll("url > [hreflang]"),
				(link) => link.getAttribute("href") ?? "",
			),
		}));
		locs.push(...entries.locs);
		alternates.push(...entries.alternates);
	}
	const listed = new Set(locs);
	expect(listed.size).toBe(locs.length);
	for (const href of alternates) expect(listed.has(href), href).toBe(true);
	const articles = [];
	const bitDetails = [];
	for (const loc of locs) {
		expect(loc.startsWith(`${SITE_ORIGIN}/`), loc).toBe(true);
		expect(loc.endsWith("/"), loc).toBe(true);
		const { pathname } = new URL(loc);
		expect(pathname).not.toMatch(/^\/(?:en\/)?404(?:\.html|\/)?$/);
		if (/^\/(?:en\/)?posts\//.test(pathname)) {
			// The per-post tests below check both routes, including unlisted ones.
			articles.push(loc);
		} else if (/^\/(?:en\/)?bits\/.+/.test(pathname)) {
			bitDetails.push(loc);
		} else {
			expect(pathname).not.toMatch(/^\/\//);
			const response = await page.request.get(pathname, { maxRedirects: 0 });
			expect(response.status(), loc).toBe(200);
		}
	}
	for (const item of cases.filter((item) => !item.path.includes("/posts/"))) {
		expect(locs).toContain(`${SITE_ORIGIN}${item.path}`);
	}
	expect(articles.sort()).toEqual(locales.flatMap(publishedUrls).sort());
	expect(bitDetails.sort()).toEqual(locales.flatMap(publishedBitUrls).sort());
	const series = locs.filter((href) =>
		/^\/(?:en\/)?series\//.test(new URL(href).pathname),
	);
	const expectedSeries = seriesIds.length
		? locales.flatMap((locale) => {
				const root =
					SITE_ORIGIN + (locale === "en" ? "/en/series/" : "/series/");
				return [root, ...seriesIds.map((id) => `${root}${id}/`)];
			})
		: [];
	expect(series.sort()).toEqual(expectedSeries.sort());
	if (!seriesIds.length) {
		for (const path of ["/series/", "/en/series/"]) {
			const response = await page.request.get(path, { maxRedirects: 0 });
			expect(response.status(), path).toBe(404);
		}
	}
});

test("robots.txt keeps build assets crawlable and advertises the sitemap", async ({
	request,
}) => {
	const response = await request.get("/robots.txt", { maxRedirects: 0 });
	expect(response.status()).toBe(200);
	const body = await response.text();

	// Astro のスタイル / スクリプト / 画像はすべて /_astro/ 配下に出る。ここを
	// Disallow すると Googlebot がページをレンダリングできない (fuwari の既定値が
	// そうなっており、Search Console で 20/23 件のリソースがブロック扱いだった)。
	const disallowed = body
		.split("\n")
		.map((line) => line.trim())
		.filter((line) => /^Disallow:/i.test(line))
		.map((line) => line.slice("Disallow:".length).trim())
		.filter((prefix) => prefix !== "");
	const asset = "/_astro/Layout.DN277Tmi.css";
	expect(disallowed.filter((prefix) => asset.startsWith(prefix))).toEqual([]);

	expect(body).toContain(
		"Content-Signal: search=yes, ai-input=yes, ai-train=yes",
	);
	expect(body).toContain("Sitemap: https://necofuryai.dev/sitemap-index.xml");
});

test("pages declare UTF-8 as the first element of head, inside the first 1024 bytes", async ({
	request,
}) => {
	// 本番の Content-Type は text/html だけで charset が付かないので、文字コードは
	// <meta charset> で決まる。HTML の仕様はこの宣言を先頭 1024 バイト以内に置くよう
	// 定めている。本番では head に GA のタグ (約 500 バイト) が入るが、
	// PUBLIC_GA_MEASUREMENT_ID を設定しない CI のビルドには入らないため、バイト位置に
	// 加えて head の最初の要素であること (間は HTML の空白だけ) も確かめる。
	const pages = [
		...cases.map((item) => ({ path: item.path, status: 200 })),
		{ path: "/missing-page/", status: 404 },
	];
	for (const { path, status } of pages) {
		const response = await request.get(path);
		expect(response.status(), path).toBe(status);
		const body = await response.body();

		const start = body.indexOf("<meta charset");
		expect(start, `${path}: <meta charset>`).toBeGreaterThan(-1);
		const end = body.indexOf(">", start) + 1;
		expect(end, `${path}: end byte of <meta charset>`).toBeLessThanOrEqual(
			1024,
		);
		expect(body.subarray(start, end).toString(), path).toMatch(
			/^<meta charset="utf-8"\s*\/?>$/i,
		);
		expect(
			body.indexOf("<meta charset", end),
			`${path}: second <meta charset>`,
		).toBe(-1);

		const headOpen = body.indexOf("<head>");
		expect(headOpen, `${path}: <head>`).toBeGreaterThan(-1);
		expect(start, `${path}: <meta charset> inside head`).toBeGreaterThan(
			headOpen,
		);
		expect(
			body.subarray(headOpen + "<head>".length, start).toString(),
			`${path}: markup before <meta charset> in head`,
		).toMatch(/^[\t\n\f\r ]*$/);
	}
});

test("Markdown and KaTeX styles load only on the routes that use them", async ({
	page,
	request,
}) => {
	// Check the CSS itself, since a global import can hide in a shared bundle.
	const cache = new Map<string, string>();
	const paths = new Set(cases.map(({ path }) => path));
	for (const locale of locales) {
		for (const post of posts)
			if (post.ja) paths.add(postUrl(post.slug, locale).pathname);
		for (const bit of bits)
			if (bit.ja) paths.add(bitUrl(bit.slug, locale).pathname);
	}
	for (const path of paths) {
		const response = await request.get(path);
		expect(response.status(), path).toBe(200);
		const { markdown, math, links, styles } = await page.evaluate(
			(html) => {
				const doc = new DOMParser().parseFromString(html, "text/html");
				return {
					// The Bits index imports BitCard even with an empty catalog.
					markdown: !!doc.querySelector("main .custom-md, [data-empty-bits]"),
					math: !!doc.querySelector(".custom-md .katex > .katex-mathml"),
					styles: Array.from(
						doc.head.querySelectorAll("style"),
						(style) => style.textContent ?? "",
					),
					links: Array.from(
						doc.head.querySelectorAll('link[rel="stylesheet"]'),
						(link) => link.getAttribute("href"),
					),
				};
			},
			await response.text(),
		);
		for (const href of links) {
			if (!href?.startsWith("/_astro/")) continue;
			let css = cache.get(href);
			if (css === undefined) {
				const response = await request.get(href);
				expect(response.status(), href).toBe(200);
				css = await response.text();
				cache.set(href, css);
			}
			styles.push(css);
		}
		const count = (marker: string) =>
			styles.filter((css) => css.includes(marker)).length;
		expect(count("KaTeX_Main"), path).toBe(math ? 1 : 0);
		for (const marker of ["--tw-prose-body", ".article-steps", ".bdm-title"]) {
			expect(count(marker), `${path} ${marker}`).toBe(markdown ? 1 : 0);
		}
	}
});

test("archive HTML lists published posts with UTC dates", async ({
	page,
	request,
}) => {
	for (const locale of locales) {
		const response = await request.get(
			locale === "en" ? "/en/archive/" : "/archive/",
		);
		expect(response.status()).toBe(200);
		// Only the rendered links count, not the serialized astro-island props.
		const links = await page.evaluate(
			(html) => {
				const doc = new DOMParser().parseFromString(html, "text/html");
				return Array.from(
					doc.querySelectorAll("main astro-island a"),
					(link) => ({
						href: link.getAttribute("href"),
						title: link.querySelector("span[lang]")?.textContent,
						year: link.parentElement?.firstElementChild?.textContent
							?.trim()
							.slice(0, 4),
						date: link.textContent?.trim().slice(0, 5),
					}),
				);
			},
			await response.text(),
		);
		const expected = posts.flatMap((post) => {
			if (!post.ja) return [];
			const date = post.ja.published.toISOString();
			return [
				{
					href: decodeURI(postUrl(post.slug, locale).pathname),
					title: (post[locale] ?? post.ja).title,
					year: date.slice(0, 4),
					date: date.slice(5, 10),
				},
			];
		});
		expect(links, locale).toHaveLength(expected.length);
		expect(links, locale).toEqual(expect.arrayContaining(expected));
	}
});

async function checkDiscussionLink(page: Page, html: string, number?: number) {
	const links = await page.evaluate((source) => {
		const doc = new DOMParser().parseFromString(source, "text/html");
		return Array.from(
			doc.querySelectorAll("main section#comments"),
			(section) => ({
				href: section.querySelector("a[data-no-swup]")?.getAttribute("href"),
				ignored: section.hasAttribute("data-pagefind-ignore"),
				readingExtra: section.hasAttribute("data-reading-extra"),
				frames: section.querySelectorAll("iframe").length,
			}),
		);
	}, html);
	expect(links).toEqual(
		number
			? [
					{
						href: `https://github.com/necofuryai/blog-comments/discussions/${number}`,
						ignored: true,
						readingExtra: true,
						frames: 0,
					},
				]
			: [],
	);
}

function originalBitId(slug: string): string {
	const file = new URL(`${slug}.md`, bitsDirectory);
	const { frontmatter } = parseFrontmatter(readFileSync(file, "utf8"));
	return frontmatter.bitId.toLowerCase();
}

test("Bits reaction catalog lists only published originals and their unique tags", async ({
	request,
}) => {
	const response = await request.get("/api/bits/catalog.json", {
		maxRedirects: 0,
	});
	expect(response.status()).toBe(200);
	expect(response.headers()["content-type"]).toMatch(/^application\/json\b/);
	const expected = bits.flatMap(({ slug, ja }) => {
		if (!ja) return [];
		return [
			{
				id: originalBitId(slug),
				published: ja.published.getTime(),
				tags: [...new Set(ja.tags.map((tag) => tag.trim()))],
			},
		];
	});
	const catalog = await response.json();
	expect(catalog).toBeInstanceOf(Array);
	expect(catalog).toHaveLength(expected.length);
	expect(catalog).toEqual(expect.arrayContaining(expected));
});

test("the post catalog includes only opted-in published originals, once per article", async ({
	request,
}) => {
	const response = await request.get("/api/posts/catalog.json", {
		maxRedirects: 0,
	});
	expect(response.status()).toBe(200);
	expect(response.headers()["content-type"]).toMatch(/^application\/json\b/);
	const expected = posts.flatMap(({ ja }) =>
		ja?.reactionId ? [ja.reactionId] : [],
	);
	expect(await response.json()).toEqual(expected.sort());
});

test("home links to the latest published Bits by date without duplicating the threads", async ({
	page,
}) => {
	const published = bits
		.flatMap(({ ja }) => (ja ? [ja.published.getTime()] : []))
		.sort((a, b) => b - a);
	for (const locale of locales) {
		const path = locale === "ja" ? "/" : "/en/";
		const response = await page.request.get(path, { maxRedirects: 0 });
		expect(response.status(), path).toBe(200);
		const actual = await page.evaluate(
			(html) => {
				const doc = new DOMParser().parseFromString(html, "text/html");
				const section = doc.querySelector(
					'main section[aria-labelledby="latest-bits-heading"]',
				);
				return {
					sections: doc.querySelectorAll("main #latest-bits").length,
					ignored: section?.hasAttribute("data-pagefind-ignore"),
					cards: section?.querySelectorAll(
						"article, [data-bit-reactions], [data-post-reactions], [data-bit-part], #comments",
					).length,
					links: Array.from(
						doc.querySelectorAll("main #latest-bits a"),
						(link) => ({
							href: link.getAttribute("href"),
							title: link.querySelector("[lang]")?.textContent?.trim(),
							lang: link.querySelector("[lang]")?.getAttribute("lang"),
							date: Date.parse(link.querySelector("time")?.dateTime ?? ""),
							fallback: link
								.querySelector("[lang] + span")
								?.textContent?.trim(),
						}),
					),
				};
			},
			await response.text(),
		);
		expect(actual.sections).toBe(published.length ? 1 : 0);
		expect(actual.links.map((link) => link.date)).toEqual(
			published.slice(0, 3),
		);
		if (!published.length) continue;
		expect(actual.ignored).toBe(true);
		expect(actual.cards).toBe(0);
		expect(new Set(actual.links.map((link) => link.href)).size).toBe(
			actual.links.length,
		);
		for (const link of actual.links) {
			const bit = bits.find(
				(bit) => bit.ja && bitUrl(bit.slug, locale).pathname === link.href,
			);
			const source = bit?.[locale] ?? bit?.ja;
			expect(link.title).toBe(source?.title.trim());
			expect(link.date).toBe(bit?.ja?.published.getTime());
			expect(link.lang).toBe(source?.lang);
			expect(link.fallback).toBe(
				locale === "en" && !bit?.en ? "Japanese only" : undefined,
			);
		}
	}
});

test("Bits indexes link to all published originals in the current locale", async ({
	page,
}) => {
	for (const locale of locales) {
		const path = locale === "en" ? "/en/bits/" : "/bits/";
		const response = await page.request.get(path, { maxRedirects: 0 });
		expect(response.status(), path).toBe(200);
		const { title, links, shareUrls, searchable, bitIds, order } =
			await page.evaluate(
				(html) => {
					const doc = new DOMParser().parseFromString(html, "text/html");
					const hrefs = Array.from(
						doc.querySelectorAll("main article[data-bit] > header h2 a[href]"),
						(a) => a.getAttribute("href") ?? "",
					).filter((href) => /^\/(?:en\/)?bits\/.+/.test(href));
					return {
						title: doc.querySelector("main h1")?.textContent?.trim(),
						links: [...new Set(hrefs)],
						order: Array.from(
							doc.querySelectorAll<HTMLElement>("main article[data-bit]"),
							(card) => ({
								slug: card.dataset.bit,
								pinned: card.hasAttribute("data-pinned"),
								label: card
									.querySelector("header [data-bit-pin]")
									?.textContent?.trim(),
								latest: card
									.querySelector("header [data-bit-latest]")
									?.textContent?.trim(),
								date: Date.parse(
									card.querySelector<HTMLTimeElement>("header time")
										?.dateTime ?? "",
								),
							}),
						),
						bitIds: Array.from(
							doc.querySelectorAll<HTMLElement>("main article[data-bit]"),
							(card) => [card.dataset.bit, card.dataset.bitId],
						),
						shareUrls: Array.from(
							doc.querySelectorAll<HTMLButtonElement>(
								"main article[data-bit] button[data-share-url]",
							),
							(button) => button.dataset.shareUrl,
						),
						searchable: !!doc.querySelector("[data-pagefind-body]"),
					};
				},
				await response.text(),
			);
		expect(title, path).toBe(
			locale === "en" ? "Bits" : "あたらしいインターネッツ",
		);
		const dates = bits.flatMap(({ ja }) =>
			ja ? [{ pinned: ja.pinned, date: ja.published.getTime() }] : [],
		);
		const latest = Math.max(...dates.map((part) => part.date));
		dates.sort(
			(a, b) => Number(b.pinned) - Number(a.pinned) || b.date - a.date,
		);
		expect(order.map(({ pinned, date }) => ({ pinned, date }))).toEqual(dates);
		expect(
			order.filter((item) => item.latest).map((item) => item.date),
		).toEqual(dates.length ? [latest] : []);
		const originals = new Map(bits.map((bit) => [bit.slug, bit.ja]));
		for (const item of order) {
			const original = originals.get(item.slug ?? "");
			expect(item.pinned).toBe(original?.pinned);
			expect(item.date).toBe(original?.published.getTime());
			expect(item.label).toBe(
				item.pinned ? (locale === "ja" ? "固定" : "Pinned") : undefined,
			);
			if (item.latest)
				expect(item.latest).toBe(locale === "ja" ? "最新" : "Latest");
		}
		expect(searchable, path).toBe(false);
		expect(bitIds.sort(), path).toEqual(
			bits
				.flatMap(({ slug, ja }) => (ja ? [[slug, originalBitId(slug)]] : []))
				.sort(),
		);
		const expected = bits
			.filter((bit) => bit.ja)
			.map(({ slug }) => bitUrl(slug, locale).pathname);
		expect(links.sort(), path).toEqual(expected.sort());
		const permalinks = bits.flatMap((bit) =>
			bit.ja ? [bitUrl(bit.slug, bit[locale] ? locale : "ja").href] : [],
		);
		expect(shareUrls.sort(), path).toEqual(permalinks.sort());
	}
});

// Only standalone markers in the Markdown root split a thread. A marker
// inside a code example or a blockquote is part of the manuscript.
async function bitManuscript(slug: string, locale: Locale) {
	const file = new URL(
		`${locale === "en" ? "en/" : ""}${slug}.md`,
		bitsDirectory,
	);
	const parsed = await parseMarkdown(readFileSync(file, "utf8"), {
		isPost: true,
	});
	if (!parsed) throw new Error(`Expected a published Bit at ${file}`);
	const tree: Root = parsed.tree;
	const markers = tree.children.filter(
		(node) => node.type === "html" && node.value.trim() === "<!-- thread -->",
	);
	const examples: string[] = [];
	visit(tree, (node) => {
		if (
			(node.type === "code" || node.type === "inlineCode") &&
			node.value.includes("<!-- thread -->")
		) {
			examples.push(node.value.trim());
		}
	});
	// Render the entire manuscript as a normal post with thematic breaks.
	// This preserves literal marker examples and references across parts.
	const lines = parsed.body.split(/\r\n?|\n/);
	for (const marker of markers) {
		if (!marker.position) throw new Error(`Missing marker position in ${file}`);
		lines[marker.position.start.line - 1] = "\n---\n";
	}
	return {
		count: markers.length + 1,
		examples,
		promotion: parsed.frontmatter.promotion === true,
		markdown: lines.join("\n"),
	};
}

function readBit(html: string) {
	const doc = new DOMParser().parseFromString(html, "text/html");
	const main = doc.querySelector("main");
	const article = main?.querySelector("article[data-bit]");
	const title = article?.querySelector("h1");
	const body = article?.querySelector(".custom-md");
	for (const node of main?.querySelectorAll("script, style") ?? [])
		node.remove();
	const parts = Array.from(
		body?.querySelectorAll("[data-bit-part]") ?? [],
		(part) => ({
			index: part.getAttribute("data-bit-part"),
			present: part.hasChildNodes() && !part.closest("[hidden]"),
			text: part.textContent?.trim(),
		}),
	);
	const details = {
		locale: doc.documentElement.lang,
		bitId: article?.getAttribute("data-bit-id"),
		title: title?.textContent?.trim(),
		titleLang: title?.closest("[lang]")?.getAttribute("lang"),
		bodyLang: body?.closest("[lang]")?.getAttribute("lang"),
		shareUrl: article
			?.querySelector("button[data-share-url]")
			?.getAttribute("data-share-url"),
		filter: main?.getAttribute("data-pagefind-filter"),
		searchable: Array.from(
			doc.querySelectorAll("[data-pagefind-body]"),
			(node) => {
				if (node.closest("[data-pagefind-ignore]")) return "ignored";
				if (
					node === title &&
					node.getAttribute("data-pagefind-meta") === "title"
				)
					return "title";
				return node === body ? "body" : node.tagName;
			},
		),
		canonical: Array.from(
			doc.querySelectorAll('head link[rel="canonical"]'),
			(link) => link.getAttribute("href"),
		),
		alternates: Array.from(
			doc.querySelectorAll("head link[hreflang]"),
			(link) => [link.getAttribute("hreflang"), link.getAttribute("href")],
		).sort(),
	};
	// The manuscript itself may mention the fallback label.
	title?.remove();
	body?.remove();
	return {
		...details,
		parts,
		notice: main?.textContent?.includes("Japanese only"),
	};
}

async function checkGitHubCards(page: Page, html: string, file: string) {
	const source = readFileSync(`src/content/${file}`, "utf8");
	if (!source.includes("::github")) return;
	const parsed = await parseMarkdown(source, { isPost: true });
	if (!parsed) throw new Error(`Missing published manuscript: ${file}`);
	const expected: string[] = [];
	visit(parsed.tree, "leafDirective", (node) => {
		if (node.name === "github")
			expected.push(`https://github.com/${node.attributes?.repo}`);
	});
	const cards = await page.evaluate((sourceHtml) => {
		const doc = new DOMParser().parseFromString(sourceHtml, "text/html");
		const links = Array.from(
			doc.querySelectorAll("main .custom-md a.card-github"),
		);
		return {
			hrefs: links.map((link) => link.getAttribute("href")),
			staticLinks: links.every(
				(link) =>
					link.textContent?.trim() &&
					!link.matches(".fetch-waiting, .fetch-error") &&
					!link.querySelector("script, img") &&
					link.getAttribute("rel")?.includes("noopener"),
			),
			markers: doc.querySelectorAll("github-card[data-card]").length,
		};
	}, html);
	expect(cards, file).toEqual({
		hrefs: expected,
		staticLinks: true,
		markers: 0,
	});
}

for (const bit of bits) {
	test(`Bits publication, translation and static thread: ${bit.slug}`, async ({
		page,
	}) => {
		const ja = bitUrl(bit.slug, "ja").href;
		const en = bitUrl(bit.slug, "en").href;
		let original: ReturnType<typeof readBit>["parts"] | undefined;
		for (const locale of locales) {
			const { pathname, href } = bitUrl(bit.slug, locale);
			const response = await page.request.get(pathname, { maxRedirects: 0 });
			expect(response.status(), pathname).toBe(bit.ja ? 200 : 404);
			if (!bit.ja) continue;

			const html = await response.text();
			const { parts, ...actual } = await page.evaluate(readBit, html);
			const fallback = locale === "en" && !bit.en;
			const source = bit[locale] ?? bit.ja;
			await checkGitHubCards(page, html, `bits/${source.file}`);
			await checkDiscussionLink(page, html, bit.ja.discussionNumber);
			expect(actual, pathname).toEqual({
				locale,
				bitId: originalBitId(bit.slug),
				title: source.title.trim(),
				titleLang: source.lang,
				bodyLang: source.lang,
				shareUrl: fallback ? ja : href,
				notice: fallback,
				filter: `language:${locale}`,
				searchable: fallback ? [] : ["title", "body"],
				canonical: [fallback ? ja : href],
				alternates: bit.en
					? [
							["en", en],
							["ja", ja],
							["x-default", ja],
						]
					: [],
			});
			if (fallback) {
				expect(parts, pathname).toEqual(original);
			} else {
				const { count } = await bitManuscript(bit.slug, locale);
				expect(
					parts.every((part) => part.present),
					pathname,
				).toBe(true);
				expect(
					parts.map((part) => part.index),
					pathname,
				).toEqual(
					Array.from({ length: count }, (_, index) => String(index + 1)),
				);
				if (locale === "ja") original = parts;
			}
		}
	});
}

function readArticle(html: string) {
	const doc = new DOMParser().parseFromString(html, "text/html");
	const title = doc.querySelector("#post-container h1");
	const body = doc.querySelector("#post-container .custom-md");
	const actions = doc.querySelector("#post-container .post-actions");
	const contents = doc.querySelector("#post-container nav[data-series]");
	const current = contents?.querySelector('[aria-current="page"]');
	const pager = doc.querySelector(
		"#post-container nav:has(a[rel=prev], a[rel=next])",
	);
	const localPath = (link: Element | null | undefined) => {
		const href = link?.getAttribute("href");
		return href ? encodeURI(decodeURI(href)) : undefined;
	};
	const share = actions?.querySelector<HTMLButtonElement>(
		"button[data-share-url]",
	);
	for (const node of body?.querySelectorAll("script, style") ?? [])
		node.remove();
	const related = doc.querySelector(
		'section[aria-labelledby="related-heading"]',
	);
	return {
		series: contents && {
			id: contents.getAttribute("data-series"),
			current: Number(current?.closest("li")?.getAttribute("value")),
			linkedCurrent: current?.hasAttribute("href"),
			ignored: contents.hasAttribute("data-pagefind-ignore"),
			links: Array.from(contents.querySelectorAll("ol a"), localPath),
		},
		previousPart: localPath(pager?.querySelector('[rel="prev"]')),
		nextPart: localPath(pager?.querySelector('[rel="next"]')),
		actions: {
			ignored: actions?.hasAttribute("data-pagefind-ignore"),
			sourceLanguage: actions?.querySelector("#post-edit-source span")
				?.textContent,
			sourcePath: actions?.querySelector("#post-edit-source bdi")?.textContent,
			edit: actions
				?.querySelector('a[href^="https://github.com/"]')
				?.getAttribute("href"),
			favorites: actions
				?.querySelector('a[href^="https://www.google.com/"]')
				?.getAttribute("href"),
			shareUrl: share?.dataset.shareUrl,
			shareTitle: share?.dataset.shareTitle,
		},
		related: {
			headings: doc.querySelectorAll("#related-heading").length,
			ignored: related?.hasAttribute("data-pagefind-ignore"),
			links: Array.from(related?.querySelectorAll("a") ?? [], (link) => ({
				href: link.getAttribute("href"),
				title: link.querySelector("span[lang]")?.textContent,
				fallback: link.textContent?.includes("(Japanese only)"),
			})),
		},
		licenseUrl: doc.querySelector(".license-container a")?.getAttribute("href"),
		hasViewCount: !!doc.querySelector("#post-container [data-post-views]"),
		reactions: Array.from(
			doc.querySelectorAll("[data-post-reactions]"),
			(el) => ({
				id: el.getAttribute("data-post-reactions"),
				ignored: el.hasAttribute("data-pagefind-ignore"),
				readingExtra: el.hasAttribute("data-reading-extra"),
			}),
		),
		text: body?.textContent?.trim(),
		locale: doc.documentElement.lang,
		title: title?.textContent?.trim(),
		lang: body?.getAttribute("lang"),
		notice: doc.querySelector("#content-wrapper > p")?.textContent?.trim(),
		searchTitle: title?.hasAttribute("data-pagefind-body"),
		searchBody: body?.hasAttribute("data-pagefind-body"),
		canonical: Array.from(
			doc.querySelectorAll('head link[rel="canonical"]'),
			(link) => link.getAttribute("href"),
		),
		alternates: Array.from(
			doc.querySelectorAll("head link[hreflang]"),
			(link) => [link.getAttribute("hreflang"), link.getAttribute("href")],
		).sort(),
	};
}

const normalize = (value?: string | null) =>
	value?.normalize("NFKC").trim().toLowerCase();

for (const post of posts) {
	test(`publication, translation and related posts: ${post.slug}`, async ({
		page,
	}) => {
		const ja = postUrl(post.slug, "ja").href;
		const en = postUrl(post.slug, "en").href;
		const tags = new Set(post.ja?.tags.map(normalize).filter(Boolean));
		const category = normalize(post.ja?.category);
		const candidates = posts.filter(
			(other) =>
				other.ja &&
				other.slug !== post.slug &&
				(other.ja.tags.some((tag) => tags.has(normalize(tag))) ||
					(category && category === normalize(other.ja.category))),
		);
		const bodies: Partial<Record<Locale, string>> = {};
		for (const locale of locales) {
			const { pathname, href } = postUrl(post.slug, locale);
			const response = await page.request.get(pathname, { maxRedirects: 0 });
			expect(response.status(), pathname).toBe(post.ja ? 200 : 404);
			if (!post.ja) continue;

			const html = await response.text();
			const { text, related, reactions, ...actual } = await page.evaluate(
				readArticle,
				html,
			);
			const fallback = locale === "en" && !post.en;
			const source = post[locale] ?? post.ja;
			await checkGitHubCards(page, html, `posts/${source.file}`);
			await checkDiscussionLink(page, html, post.ja.discussionNumber);
			// A preview may receive the switch only at build time. In CI the
			// same flag is available here, so a missing control must fail.
			const flag = process.env.PUBLIC_BITS_REACTIONS;
			const enabled =
				flag === undefined ? reactions.length > 0 : flag === "true";
			expect(reactions, pathname).toEqual(
				enabled && post.ja.reactionId
					? [{ id: post.ja.reactionId, ignored: true, readingExtra: true }]
					: [],
			);
			bodies[locale] = text;
			const membership = post.ja.series;
			const parts = installments.filter((part) => part.id === membership?.id);
			const index = parts.findIndex((part) => part.slug === post.slug);
			const url = (part: (typeof parts)[number]) =>
				postUrl(part.slug, locale).pathname;
			expect(actual, pathname).toEqual({
				series: membership
					? {
							id: membership.id,
							current: membership.order,
							linkedCurrent: false,
							ignored: true,
							links: parts.filter((part) => part.slug !== post.slug).map(url),
						}
					: null,
				previousPart: index > 0 ? url(parts[index - 1]) : undefined,
				nextPart: parts[index + 1] ? url(parts[index + 1]) : undefined,
				actions: {
					ignored: true,
					sourceLanguage:
						locale === "ja"
							? "日本語の原稿"
							: fallback
								? "Japanese original"
								: "English translation",
					sourcePath: source.file,
					edit: `https://github.com/necofuryai/necofuryai.dev/blob/main/src/content/posts/${source.file.split("/").map(encodeURIComponent).join("/")}`,
					favorites:
						"https://www.google.com/preferences/favorites?q=necofuryai.dev",
					shareUrl: fallback ? ja : href,
					shareTitle: source.title,
				},
				licenseUrl: fallback ? ja : href,
				hasViewCount: false,
				locale,
				title: source.title,
				lang: source.lang,
				notice: fallback
					? "This post is currently available in Japanese only."
					: undefined,
				searchTitle: !fallback,
				searchBody: !fallback,
				canonical: [fallback ? ja : href],
				alternates: post.en
					? [
							["en", en],
							["ja", ja],
							["x-default", ja],
						]
					: [],
			});
			expect(related.headings, pathname).toBe(candidates.length ? 1 : 0);
			expect(related.links, pathname).toHaveLength(
				Math.min(candidates.length, 3),
			);
			const urls = related.links.map((link) => link.href);
			expect(new Set(urls).size).toBe(urls.length);
			for (const link of related.links) {
				expect(related.ignored).toBe(true);
				const candidate = candidates.find(
					(other) =>
						link.href === decodeURI(postUrl(other.slug, locale).pathname),
				);
				expect(candidate, link.href ?? "").toBeDefined();
				expect(link.title).toBe((candidate?.[locale] ?? candidate?.ja)?.title);
				expect(link.fallback).toBe(locale === "en" && !candidate?.en);
			}
		}
		if (post.ja && !post.en) expect(bodies.en).toBe(bodies.ja);
	});
}

async function readSocialMetadata(page: Page, path: string) {
	const response = await page.request.get(path, { maxRedirects: 0 });
	expect(response.status(), path).toBe(200);
	// Social crawlers read the initial HTML. Keep duplicates visible in the arrays.
	return page.evaluate(
		(html) => {
			const { head } = new DOMParser().parseFromString(html, "text/html");
			const meta = (key: string) => {
				const attr =
					key.startsWith("og:") || key === "twitter:url" ? "property" : "name";
				return Array.from(
					head.querySelectorAll<HTMLMetaElement>(`meta[${attr}="${key}"]`),
					(tag) => tag.content,
				);
			};
			return {
				title: head.querySelector("title")?.textContent,
				canonical: Array.from(
					head.querySelectorAll('link[rel="canonical"]'),
					(link) => link.getAttribute("href"),
				),
				images: {
					og: meta("og:image"),
					twitter: meta("twitter:image"),
					card: meta("twitter:card"),
					type: meta("og:image:type"),
					width: meta("og:image:width"),
					height: meta("og:image:height"),
					alt: meta("og:image:alt"),
					twitterAlt: meta("twitter:image:alt"),
				},
				article: {
					type: meta("og:type"),
					title: meta("og:title"),
					twitterTitle: meta("twitter:title"),
					url: meta("og:url"),
					twitterUrl: meta("twitter:url"),
					description: meta("description"),
					ogDescription: meta("og:description"),
					twitterDescription: meta("twitter:description"),
				},
				jsonLd: Array.from(
					head.querySelectorAll('script[type="application/ld+json"]'),
					(script) => JSON.parse(script.textContent ?? ""),
				),
			};
		},
		await response.text(),
	);
}

test("Bits and paginated post lists describe each page in the initial HTML", async ({
	page,
}) => {
	const lastPage = Math.ceil(
		posts.filter((post) => post.ja).length / PAGE_SIZE,
	);
	const descriptions = new Set<string>();
	for (const locale of locales) {
		const root = locale === "en" ? "/en/" : "/";
		const paths = [root, `${root}bits/`];
		for (let number = 2; number <= lastPage; number++)
			paths.push(`${root}${number}/`);
		for (const path of paths) {
			const { title, canonical, article, jsonLd } = await readSocialMetadata(
				page,
				path,
			);
			const description = article.description[0];
			expect(description, path).toMatch(/\S/);
			expect(description, path).not.toBe(title);
			expect(descriptions.has(description), path).toBe(false);
			descriptions.add(description);
			expect(canonical, path).toEqual([SITE_ORIGIN + path]);
			expect(article, path).toMatchObject({
				title: [title],
				twitterTitle: [title],
				description: [description],
				ogDescription: [description],
				twitterDescription: [description],
			});
			if (path === root) expect(jsonLd).toMatchObject([{ "@type": "WebSite" }]);
			const number = path.match(/\/(\d+)\/$/)?.[1];
			if (number) {
				const label = locale === "en" ? `Page ${number}` : `${number}ページ目`;
				expect(title, path).toContain(label);
				expect(description, path).toContain(label);
				expect(jsonLd, path).toEqual([]);
			}
		}
	}
});

function publicCover(image: string) {
	if (/^https?:\/\//.test(image)) return image;
	return image.startsWith("/") ? new URL(image, SITE_ORIGIN).href : undefined;
}

for (const { kind, entries, urlFor } of [
	{ kind: "post", entries: posts, urlFor: postUrl },
	{ kind: "bit", entries: bits, urlFor: bitUrl },
] as const) {
	test(`published ${kind}s share their social image across metadata and generate only the required cards`, async ({
		page,
	}) => {
		const cards: string[] = [];
		for (const post of entries) {
			if (!post.ja) continue;
			let originalImage: string | undefined;
			let originalDescription: string | undefined;
			for (const locale of locales) {
				const { pathname, href } = urlFor(post.slug, locale);
				const { images, article, jsonLd } = await readSocialMetadata(
					page,
					pathname,
				);
				const source = post[locale] ?? post.ja;
				const cover = kind === "post" ? publicCover(source.image) : undefined;
				const image = cover ?? images.og[0] ?? "";
				const title =
					source.title.trim() ||
					(locale === "en" && post.en ? "Untitled" : "無題");
				const alt = cover ? [] : [`${title} — necofuryai.dev`];
				expect(images, pathname).toEqual({
					og: [image],
					twitter: [image],
					card: ["summary_large_image"],
					type: cover ? [] : ["image/png"],
					width: cover ? [] : ["1200"],
					height: cover ? [] : ["630"],
					alt,
					twitterAlt: alt,
				});
				const canonical = post[locale] ? href : urlFor(post.slug, "ja").href;
				const pageTitle = `${title} - necofuryai.dev`;
				const description = article.description[0];
				expect(description, pathname).toMatch(/\S/);
				if (locale === "ja") originalDescription = description;
				if (!post[locale])
					expect(description, pathname).toBe(originalDescription);
				expect(article, pathname).toEqual({
					type: ["article"],
					title: [pageTitle],
					twitterTitle: [pageTitle],
					url: [canonical],
					twitterUrl: [canonical],
					description: [description],
					ogDescription: [description],
					twitterDescription: [description],
				});
				const published = post.ja.published.toISOString();
				expect(jsonLd, pathname).toMatchObject([
					{
						"@context": "https://schema.org",
						"@type": "BlogPosting",
						image,
						url: canonical,
						headline: title,
						description,
						inLanguage: source.lang,
						datePublished: kind === "bit" ? published : published.slice(0, 10),
						keywords:
							kind === "bit"
								? post.ja.tags.map((tag) => tag.trim())
								: post.ja.tags,
						author: {
							"@type": "Person",
							"@id": `${SITE_ORIGIN}/about/#person`,
							name: "necofuryai",
						},
					},
				]);
				if (kind === "post") {
					const updated = source.updated?.toISOString().slice(0, 10);
					expect(jsonLd[0].dateModified, pathname).toBe(
						updated && updated > published.slice(0, 10) ? updated : undefined,
					);
				}
				if (locale === "ja") originalImage = image;
				if (!post[locale]) {
					expect(image, pathname).toBe(originalImage);
				} else if (!cover) {
					const file = image.slice(image.lastIndexOf("/") + 1);
					expect(file, pathname).toMatch(
						new RegExp(`^${locale}-[0-9a-f]{20}\\.png$`),
					);
					expect(image, pathname).toBe(`${SITE_ORIGIN}/${kind}-cards/${file}`);
					cards.push(file);
				}
			}
		}

		// A draft, fallback or orphan must not leave an unreferenced file behind.
		// Comparing arrays also catches two posts accidentally sharing one filename.
		const directory = new URL(`../../dist/${kind}-cards/`, import.meta.url);
		const files = existsSync(directory) ? readdirSync(directory) : [];
		expect(files.sort()).toEqual(cards.sort());
		for (const file of cards) {
			// Only fetch validated filenames from the local preview, never a cover URL.
			const response = await page.request.get(`/${kind}-cards/${file}`, {
				maxRedirects: 0,
			});
			expect(response.status(), file).toBe(200);
			expect(response.headers()["content-type"], file).toMatch(/^image\/png\b/);
			const body = await response.body();
			expect(body.equals(readFileSync(new URL(file, directory))), file).toBe(
				true,
			);
			expect(await sharp(body).metadata(), file).toMatchObject({
				format: "png",
				width: 1200,
				height: 630,
			});
		}
	});
}
