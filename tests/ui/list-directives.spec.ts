import { expect, test } from "@playwright/test";
import { articlePath } from "./routes";

// Unit tests cover the Markdown transform. Exercise the production stylesheet
// with its output without publishing demonstration articles.
test.beforeEach(async ({ page }) => {
	await page.route("**/*", async (route) => {
		const url = new URL(route.request().url());
		if (url.hostname !== "127.0.0.1" && url.hostname !== "localhost")
			return route.abort();
		const path = decodeURI(url.pathname);
		if (path !== articlePath && path !== `/en${articlePath}`)
			return route.continue();
		const en = path.startsWith("/en/");
		const example = `<section data-list-example>
			<ol start="9" class="article-steps" role="list" aria-label="${en ? "Steps" : "手順"}">
				<li><p><strong>Build</strong></p><ul><li>Nested</li></ul></li>
				<li><p><strong>Verify</strong></p><p>${"long-text-".repeat(16)}</p></li>
			</ol>
			<ol><li>Ordinary</li></ol>
		</section>`;
		const response = await route.fetch();
		const body = (await response.text()).replace(
			/<div [^>]*class="[^"]*\bcustom-md\b[^"]*"[^>]*>/,
			(tag) => tag + example,
		);
		await route.fulfill({ response, body });
	});
});

test.afterEach(async ({ page }) => {
	await page.unrouteAll({ behavior: "wait" });
});

test.use({ javaScriptEnabled: false });
for (const en of [false, true]) {
	test(`steps preserve list semantics and leave nested and ordinary lists alone: ${en ? "en" : "ja"}`, async ({
		page,
	}) => {
		if (en) {
			await page.setViewportSize({ width: 320, height: 640 });
			await page.emulateMedia({ colorScheme: "dark" });
		}
		await page.goto(en ? `/en${articlePath}` : articlePath);
		const example = page.locator("[data-list-example]");
		const list = example.getByRole("list", {
			name: en ? "Steps" : "手順",
			exact: true,
		});
		await expect(list).toHaveAttribute("start", "9");
		const items = list.locator(":scope > li");
		await expect(items).toHaveCount(2);
		expect(
			await items.evaluateAll((els) =>
				els.map((el) => {
					const marker = getComputedStyle(el, "::before");
					const line = getComputedStyle(el, "::after");
					return {
						numbered: marker.content.includes("counter(list-item)"),
						line: line.content !== "none",
						clear:
							Number.parseFloat(getComputedStyle(el).paddingInlineStart) >
							Number.parseFloat(marker.width),
						fits: el.scrollWidth <= el.clientWidth,
					};
				}),
			),
		).toEqual([
			{ numbered: true, line: true, clear: true, fits: true },
			{ numbered: true, line: false, clear: true, fits: true },
		]);
		await expect(list.locator("ul")).toHaveCSS("list-style-type", "disc");
		await expect(example.locator("ol").last()).toHaveCSS(
			"list-style-type",
			"decimal",
		);
		await page.emulateMedia({ media: "print" });
		await expect(list).toHaveCSS("list-style-type", "decimal");
	});
}
