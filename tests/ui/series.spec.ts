import { expect, test } from "@playwright/test";
import { installments, locales, postUrl, seriesIds } from "./routes";

test.beforeEach(async ({ page }) => {
	await page.route("**/*", (route) => {
		const { hostname } = new URL(route.request().url());
		return hostname === "127.0.0.1" || hostname === "localhost"
			? route.continue()
			: route.abort();
	});
});

for (const locale of locales) {
	const prefix = locale === "ja" ? "" : "/en";
	const catalog = `${prefix}/series/`;
	test(`the series tab follows the published catalog on both lists: ${locale}`, async ({
		page,
	}) => {
		await page.setViewportSize({ width: 320, height: 680 });
		await page.emulateMedia({ colorScheme: "dark" });
		const tab = page.locator(`.content-tabs a[href="${catalog}"]`);
		for (const path of ["/bits/", "/"]) {
			await page.goto(prefix + path);
			if (seriesIds.length === 0) {
				await expect(tab).toHaveCount(0);
				await expect(page.locator(".content-tabs a")).toHaveCount(2);
			} else {
				await expect(tab).toBeInViewport({ ratio: 1 });
				await expect(tab).toHaveText(locale === "ja" ? "シリーズ" : "Series");
			}
		}
		if (seriesIds.length === 0) return;
		await expect(page.locator("html")).toHaveClass(/swup-enabled/);
		await page.evaluate(
			() => (document.documentElement.dataset.seriesVisit = "true"),
		);
		await tab.click();
		await expect(page).toHaveURL(catalog);
		await expect(tab).toHaveAttribute("aria-current", "page");
		const list = page.locator("main [data-series-page] .series-link");
		await expect(list).toHaveCount(seriesIds.length);
		const hrefs = await list.evaluateAll((links) =>
			links.map((link) => link.getAttribute("href")),
		);
		expect(hrefs.sort()).toEqual(
			seriesIds.map((id) => `${catalog}${id}/`).sort(),
		);
		expect(
			await page.evaluate(() => document.documentElement.scrollWidth),
		).toBeLessThanOrEqual(320);
		await expect(page.locator("html")).toHaveAttribute(
			"data-series-visit",
			"true",
		);
	});

	for (const id of seriesIds) {
		const parts = installments.filter((part) => part.id === id);
		const name = parts.find((part) => part.title)?.title?.trim() ?? id;
		const translation = parts.find((part) => part.titleEn)?.titleEn?.trim();
		test(`series contents use the original order, localized links and fallback labels: ${locale}/${id}`, async ({
			page,
		}) => {
			await page.goto(`${catalog}${id}/`);
			await expect(
				page.locator(`.content-tabs a[href="${catalog}"]`),
			).toHaveAttribute("aria-current", "true");
			await expect(page.locator("main h1")).toHaveText(
				locale === "en" && translation ? translation : name,
			);
			const searchable =
				locale === "ja" ||
				(parts.some((part) => part.en) &&
					(!!translation || !parts.some((part) => part.title)));
			await expect(page.locator("main [data-pagefind-body]")).toHaveCount(
				searchable ? 1 : 0,
			);
			await expect(page.locator("main .series-parts")).toHaveAttribute(
				"data-pagefind-ignore",
			);
			const rows = page.locator("main .series-parts li");
			await expect(rows).toHaveCount(parts.length);
			for (const [i, part] of parts.entries()) {
				const row = rows.nth(i);
				await expect(row).toHaveAttribute("value", String(part.order));
				await expect(row.getByRole("link")).toHaveJSProperty(
					"href",
					new URL(postUrl(part.slug, locale).pathname, page.url()).href,
				);
				const fallback = locale === "en" && !part.en;
				await expect(row.locator("[lang]")).toHaveText(part[locale] ?? part.ja);
				await expect(row.locator("[lang]")).toHaveAttribute(
					"lang",
					fallback ? "ja" : locale,
				);
				expect((await row.innerText()).includes("Japanese only")).toBe(
					fallback,
				);
			}
		});
	}
}

const sample = seriesIds.find(
	(id) => installments.filter((p) => p.id === id).length > 1,
);
if (sample) {
	const [first, second] = installments.filter((part) => part.id === sample);
	const firstPath = postUrl(first.slug, "ja").pathname;
	const secondPath = postUrl(second.slug, "ja").pathname;
	test("series disclosure, focus mode and the next part survive Swup visits", async ({
		page,
	}) => {
		await page.goto(firstPath);
		await expect(page.locator("html")).toHaveClass(/swup-enabled/);
		await page.evaluate(
			() => (document.documentElement.dataset.seriesVisit = "yes"),
		);
		const nav = page.locator("nav[data-series]");
		await nav.locator("summary").press("Enter");
		const current = nav.locator('[aria-current="page"]');
		await expect(current).toBeVisible();
		await expect(current).toContainText(first.ja);
		const next = page.locator('#post-container a[rel="next"]');
		await page.getByRole("button", { name: "集中読書モード" }).click();
		await expect(nav).toBeHidden();
		await expect(next).toBeHidden();
		await page.keyboard.press("Escape");
		await expect(current).toBeVisible();
		await next.click();
		await expect(page).toHaveURL(secondPath);
		await expect(current).toContainText(second.ja);
		await expect(
			page.locator('#post-container a[rel="prev"]'),
		).toHaveJSProperty("href", new URL(firstPath, page.url()).href);
		await page.goBack();
		await expect(page).toHaveURL(firstPath);
		await expect(current).toContainText(first.ja);
		await expect(page.locator("html")).toHaveAttribute(
			"data-series-visit",
			"yes",
		);
	});

	test.describe("static series navigation", () => {
		test.use({ javaScriptEnabled: false });
		test("all parts remain accessible from a narrow article without JavaScript", async ({
			page,
		}) => {
			await page.setViewportSize({ width: 320, height: 650 });
			await page.goto(firstPath);
			const nav = page.locator("nav[data-series]");
			await nav.locator("summary").click();
			await expect(nav.locator('[aria-current="page"]')).toBeVisible();
			expect(await nav.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
				true,
			);
			await nav.locator("ol a").first().click();
			await expect(page).toHaveURL(secondPath);
			await expect(page.locator("main h1")).toHaveText(second.ja);
		});
	});
}
