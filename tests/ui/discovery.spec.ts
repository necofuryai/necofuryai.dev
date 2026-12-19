import { expect, test } from "@playwright/test";
import { sitePosts } from "./post-sources";

const posts = sitePosts().filter((post) => post.ja);
const normalize = (value?: string | null) =>
	value?.normalize("NFKC").trim().toLowerCase();

// Check the static HTML independently of the implementation's ranking helpers.
for (const locale of ["ja", "en"] as const) {
	test(`article recommendations and view counts use published posts only: ${locale}`, async ({
		page,
	}) => {
		const prefix = locale === "en" ? "/en" : "";
		const path = (slug: string) => `${prefix}/posts/${slug}/`;
		const viewed = [];
		for (const post of posts) {
			const response = await page.request.get(path(post.slug), {
				maxRedirects: 0,
			});
			expect(response.status(), post.slug).toBe(200);
			const actual = await page.evaluate(
				(html) => {
					const doc = new DOMParser().parseFromString(html, "text/html");
					const related = doc.querySelector(
						'section[aria-labelledby="related-heading"]',
					);
					return {
						headings: doc.querySelectorAll("#related-heading").length,
						ignored: related?.hasAttribute("data-pagefind-ignore"),
						links: Array.from(related?.querySelectorAll("a") ?? [], (link) => ({
							href: link.getAttribute("href"),
							title: link.querySelector("span[lang]")?.textContent,
							fallback: link.textContent?.includes("(Japanese only)"),
						})),
						count: doc
							.querySelector("#post-container [data-post-views]")
							?.getAttribute("data-post-views"),
					};
				},
				await response.text(),
			);
			const tags = new Set(post.ja?.tags.map(normalize).filter(Boolean));
			const category = normalize(post.ja?.category);
			const candidates = posts.filter(
				(other) =>
					other.slug !== post.slug &&
					(other.ja?.tags.some((tag) => tags.has(normalize(tag))) ||
						(category && category === normalize(other.ja?.category))),
			);
			expect(actual.headings).toBe(candidates.length ? 1 : 0);
			expect(actual.links).toHaveLength(Math.min(candidates.length, 3));
			const urls = actual.links.map((link) => link.href);
			expect(new Set(urls).size).toBe(urls.length);
			for (const link of actual.links) {
				expect(actual.ignored).toBe(true);
				const candidate = candidates.find(
					(other) => link.href === path(other.slug),
				);
				expect(candidate, link.href ?? "").toBeDefined();
				expect(link.title).toBe((candidate?.[locale] ?? candidate?.ja)?.title);
				expect(link.fallback).toBe(locale === "en" && !candidate?.en);
			}
			if (actual.count !== undefined) {
				expect(actual.count).toMatch(/^[1-9]\d*$/);
				viewed.push({ slug: post.slug, count: Number(actual.count) });
			}
		}

		const home = await page.request.get(`${prefix}/`);
		expect(home.status()).toBe(200);
		const ranking = await page.evaluate(
			(html) => {
				const doc = new DOMParser().parseFromString(html, "text/html");
				return {
					headings: doc.querySelectorAll("#popular-heading").length,
					entries: Array.from(
						doc.querySelectorAll("#sidebar #popular-posts a"),
						(link) => ({
							href: link.getAttribute("href"),
							count: Number(link.getAttribute("data-views")),
						}),
					),
					cards: Array.from(
						doc.querySelectorAll("main [data-post-views]"),
						(entry) => ({
							href: entry
								.closest(".card-base")
								?.querySelector("a")
								?.getAttribute("href"),
							count: Number(entry.getAttribute("data-post-views")),
						}),
					),
				};
			},
			await home.text(),
		);
		expect(ranking.headings).toBe(viewed.length >= 2 ? 1 : 0);
		expect(ranking.entries.map((e) => e.count)).toEqual(
			viewed.length < 2
				? []
				: viewed
						.map((item) => item.count)
						.sort((a, b) => b - a)
						.slice(0, 5),
		);
		expect(new Set(ranking.entries.map((e) => e.href)).size).toBe(
			ranking.entries.length,
		);
		for (const { href, count } of [...ranking.cards, ...ranking.entries]) {
			expect(
				viewed.find((item) => path(item.slug) === href)?.count,
				href ?? "",
			).toBe(count);
		}
	});
}
