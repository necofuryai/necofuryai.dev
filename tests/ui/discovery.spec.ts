import { existsSync, readdirSync, readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import type { Root } from "mdast";
import sharp from "sharp";
import { parseMarkdown } from "../../scripts/markdown-source";
import {
	bits,
	bitsDirectory,
	bitUrl,
	cases,
	type Locale,
	locales,
	posts,
	postUrl,
	SITE_ORIGIN,
} from "./routes";

// The preview serves the same files to both browsers. Use DOMParser on the
// original responses so hydration and Swup cannot mask publication mistakes.
function publishedUrls(locale: Locale) {
	return posts
		.filter((post) => post[locale])
		.map(({ slug }) => postUrl(slug, locale).href);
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
	test(`RSS lists exactly the published posts: ${locale}`, async ({ page }) => {
		const path = locale === "en" ? "/en/rss.xml" : "/rss.xml";
		const feed = await readXml(page, path, "rss");
		const { language, items } = await feed.evaluate((doc) => ({
			language: doc.querySelector("channel > language")?.textContent,
			items: Array.from(doc.querySelectorAll("channel > item"), (item) => {
				const html =
					item.getElementsByTagNameNS("*", "encoded")[0]?.textContent ?? "";
				const body = new DOMParser().parseFromString(html, "text/html");
				return {
					link: item.querySelector("link")?.textContent,
					title: item.querySelector("title")?.textContent,
					date: item.querySelector("pubDate")?.textContent,
					heading: body.querySelector("h1,h2,h3,h4,h5,h6")?.textContent,
				};
			}),
		}));
		expect(language).toBe(locale);
		// Compare arrays so a duplicated item cannot disappear into a Set.
		expect(items.map((item) => item.link).sort()).toEqual(
			publishedUrls(locale).sort(),
		);
		const byLink = new Map(items.map((item) => [item.link, item]));
		for (const post of posts) {
			const source = post[locale];
			if (!source || !post.ja) continue;
			const url = postUrl(post.slug, locale).href;
			const item = byLink.get(url);
			expect(item?.title, url).toBe(source.title);
			expect(item?.date, url).toBe(post.ja.published.toUTCString());
			if (source.heading) expect(item?.heading, url).toBe(source.heading);
		}
	});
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
	const expectedBits = locales.flatMap((locale) =>
		bits
			.filter((bit) => bit[locale])
			.map(({ slug }) => bitUrl(slug, locale).href),
	);
	expect(bitDetails.sort()).toEqual(expectedBits.sort());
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

test("Bits indexes link to all published originals in the current locale", async ({
	page,
}) => {
	for (const locale of locales) {
		const path = locale === "en" ? "/en/bits/" : "/bits/";
		const response = await page.request.get(path, { maxRedirects: 0 });
		expect(response.status(), path).toBe(200);
		const { title, links } = await page.evaluate(
			(html) => {
				const doc = new DOMParser().parseFromString(html, "text/html");
				const hrefs = Array.from(
					doc.querySelectorAll("main article[data-bit] > header h2 a[href]"),
					(a) => a.getAttribute("href") ?? "",
				).filter((href) => /^\/(?:en\/)?bits\/.+/.test(href));
				return {
					title: doc.querySelector("main h1")?.textContent?.trim(),
					links: [...new Set(hrefs)],
				};
			},
			await response.text(),
		);
		expect(title, path).toBe(
			locale === "en" ? "Bits" : "あたらしいインターネッツ",
		);
		const expected = bits
			.filter((bit) => bit.ja)
			.map(({ slug }) => bitUrl(slug, locale).pathname);
		expect(links.sort(), path).toEqual(expected.sort());
	}
});

// Only standalone markers in the Markdown root split a thread. A marker
// inside a code example or a blockquote is part of the manuscript.
async function bitPartCount(slug: string, locale: Locale) {
	const file = new URL(
		`${locale === "en" ? "en/" : ""}${slug}.md`,
		bitsDirectory,
	);
	const parsed = await parseMarkdown(readFileSync(file, "utf8"), {
		isPost: true,
	});
	if (!parsed) throw new Error(`Expected a published Bit at ${file}`);
	const tree: Root = parsed.tree;
	return (
		1 +
		tree.children.filter(
			(node) => node.type === "html" && node.value.trim() === "<!-- thread -->",
		).length
	);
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
		title: title?.textContent?.trim(),
		titleLang: title?.closest("[lang]")?.getAttribute("lang"),
		bodyLang: body?.closest("[lang]")?.getAttribute("lang"),
		searchable: !!main?.querySelector("[data-pagefind-body]"),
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

			const { parts, ...actual } = await page.evaluate(
				readBit,
				await response.text(),
			);
			const fallback = locale === "en" && !bit.en;
			const source = bit[locale] ?? bit.ja;
			expect(actual, pathname).toEqual({
				locale,
				title: source.title.trim(),
				titleLang: source.lang,
				bodyLang: source.lang,
				notice: fallback,
				searchable: false,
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
				const count = await bitPartCount(bit.slug, locale);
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
	for (const node of body?.querySelectorAll("script, style") ?? [])
		node.remove();
	const related = doc.querySelector(
		'section[aria-labelledby="related-heading"]',
	);
	return {
		related: {
			headings: doc.querySelectorAll("#related-heading").length,
			ignored: related?.hasAttribute("data-pagefind-ignore"),
			links: Array.from(related?.querySelectorAll("a") ?? [], (link) => ({
				href: link.getAttribute("href"),
				title: link.querySelector("span[lang]")?.textContent,
				fallback: link.textContent?.includes("(Japanese only)"),
			})),
		},
		hasViewCount: !!doc.querySelector("#post-container [data-post-views]"),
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

			const { text, related, ...actual } = await page.evaluate(
				readArticle,
				await response.text(),
			);
			const fallback = locale === "en" && !post.en;
			const source = post[locale] ?? post.ja;
			bodies[locale] = text;
			expect(actual, pathname).toEqual({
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

async function readPostImages(page: Page, path: string) {
	const response = await page.request.get(path, { maxRedirects: 0 });
	expect(response.status(), path).toBe(200);
	// Social crawlers read the initial HTML. Keep duplicates visible in the arrays.
	return page.evaluate(
		(html) => {
			const { head } = new DOMParser().parseFromString(html, "text/html");
			const meta = (key: string) => {
				const attr = key.startsWith("og:") ? "property" : "name";
				return Array.from(
					head.querySelectorAll<HTMLMetaElement>(`meta[${attr}="${key}"]`),
					(tag) => tag.content,
				);
			};
			return {
				og: meta("og:image"),
				twitter: meta("twitter:image"),
				card: meta("twitter:card"),
				type: meta("og:image:type"),
				width: meta("og:image:width"),
				height: meta("og:image:height"),
				alt: meta("og:image:alt"),
				twitterAlt: meta("twitter:image:alt"),
				jsonLd: Array.from(
					head.querySelectorAll('script[type="application/ld+json"]'),
					(script) => {
						const data = JSON.parse(script.textContent ?? "");
						return { type: data["@type"], image: data.image };
					},
				),
			};
		},
		await response.text(),
	);
}

test("published posts share their social image across metadata and generate only the required cards", async ({
	page,
}) => {
	const cards: string[] = [];
	for (const post of posts) {
		if (!post.ja) continue;
		let originalImage: string | undefined;
		for (const locale of locales) {
			const { pathname } = postUrl(post.slug, locale);
			const images = await readPostImages(page, pathname);
			const source = post[locale] ?? post.ja;
			const cover = /^https?:\/\//.test(source.image)
				? source.image
				: source.image.startsWith("/")
					? new URL(source.image, SITE_ORIGIN).href
					: undefined;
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
				jsonLd: [{ type: "BlogPosting", image }],
			});
			if (locale === "ja") originalImage = image;
			if (!post[locale]) {
				expect(image, pathname).toBe(originalImage);
			} else if (!cover) {
				const file = image.slice(image.lastIndexOf("/") + 1);
				expect(file, pathname).toMatch(
					new RegExp(`^${locale}-[0-9a-f]{20}\\.png$`),
				);
				expect(image, pathname).toBe(`${SITE_ORIGIN}/post-cards/${file}`);
				cards.push(file);
			}
		}
	}

	// A draft, fallback or orphan must not leave an unreferenced file behind.
	// Comparing arrays also catches two posts accidentally sharing one filename.
	const directory = new URL("../../dist/post-cards/", import.meta.url);
	const files = existsSync(directory) ? readdirSync(directory) : [];
	expect(files.sort()).toEqual(cards.sort());
	for (const file of cards) {
		// Only fetch validated filenames from the local preview, never a cover URL.
		const response = await page.request.get(`/post-cards/${file}`, {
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
