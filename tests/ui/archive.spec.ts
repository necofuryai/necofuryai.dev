import { expect, test } from "@playwright/test";
import { locales, posts } from "./routes";

const published = posts.filter(({ ja }) => ja);

test.beforeEach(async ({ page }) => {
	test.skip(!published.length, "The archive has no published posts.");
	await page.route("**/*", (route) => {
		const { hostname } = new URL(route.request().url());
		return hostname === "127.0.0.1" || hostname === "localhost"
			? route.continue()
			: route.abort();
	});
});

const sample = published.find(({ ja }) => ja?.category && ja.tags.length)?.ja;
if (sample?.category) {
	const { category, tags } = sample;
	const [tag] = tags;
	const query = new URLSearchParams({ tag: "__missing__" });
	query.append("tag", tag);
	query.append("category", category);
	const count = published.filter(
		({ ja }) => ja?.tags.includes(tag) && ja.category === category,
	).length;

	test("archive retains combined filters and the match count across languages", async ({
		page,
	}) => {
		await page.goto(`/archive/?${query}`);
		const ja = page.getByRole("region", { name: "絞り込み条件" });
		await expect(ja.locator("bdi")).toHaveText(["__missing__", tag, category]);
		await expect(ja).toContainText("または");
		await expect(ja.getByRole("status")).toHaveText(`${count} 件の投稿`);
		const english = page.locator('.language-switch a[hreflang="en"]');
		await expect(english).toHaveAttribute("href", `/en/archive/?${query}`);
		await english.click();
		await expect(page).toHaveURL(`/en/archive/?${query}`);
		const en = page.getByRole("region", { name: "Active filters" });
		await expect(en.locator("bdi")).toHaveText(["__missing__", tag, category]);
		await expect(en).toContainText("Categories");
		await expect(en.getByRole("status")).toHaveText(
			`${count} ${count === 1 ? "post" : "posts"}`,
		);
		await expect(page.locator('main a[href^="/en/posts/"]')).toHaveCount(count);
	});
}

for (const locale of locales) {
	const ja = locale === "ja";
	const prefix = ja ? "" : "/en";
	const archive = `${prefix}/archive/`;
	const articles = `main a[href^="${prefix}/posts/"]`;
	test(`archive wraps unknown filters on mobile and clears them via Swup: ${locale}`, async ({
		page,
	}) => {
		await page.setViewportSize({ width: 320, height: 640 });
		await page.emulateMedia({ colorScheme: "dark" });
		const tag = `<em>${"x".repeat(120)}</em>`;
		const query = new URLSearchParams({ tag, uncategorized: "true" });
		await page.goto(`${archive}?${query}`);
		const filters = page.getByRole("region", {
			name: ja ? "絞り込み条件" : "Active filters",
		});
		await expect(filters.locator("bdi")).toHaveText(tag);
		await expect(filters).toContainText(ja ? "カテゴリなし" : "Uncategorized");
		await expect(filters.getByRole("status")).toHaveText(
			ja ? "0 件の投稿" : "0 posts",
		);
		await expect(filters).toContainText(
			ja ? "条件に合う記事はありません" : "No posts match these filters.",
		);
		await expect(page.locator(articles)).toHaveCount(0);
		expect(
			await filters.evaluate((el) => el.scrollWidth <= el.clientWidth),
		).toBe(true);
		const clear = filters.getByRole("link", {
			name: ja ? "絞り込みを解除" : "Clear filters",
		});
		await expect(clear).toHaveAttribute("href", archive);
		await expect(page.locator("html")).toHaveClass(/swup-enabled/);
		await page.evaluate(
			() => (document.documentElement.dataset.archiveVisit = "yes"),
		);
		await clear.click();
		await expect(page).toHaveURL(archive);
		await expect(filters).toHaveCount(0);
		await expect(page.locator(articles)).toHaveCount(published.length);
		await expect(page.locator("html")).toHaveAttribute(
			"data-archive-visit",
			"yes",
		);
	});
}

test.describe("static archive", () => {
	test.use({ javaScriptEnabled: false });
	test("all posts remain accessible without JS", async ({ page }) => {
		await page.goto("/archive/?tag=__missing__");
		await expect(page.locator('main a[href^="/posts/"]')).toHaveCount(
			published.length,
		);
		const filters = page.getByRole("region", { name: "絞り込み条件" });
		await expect(filters).toHaveCount(0);
	});
});
