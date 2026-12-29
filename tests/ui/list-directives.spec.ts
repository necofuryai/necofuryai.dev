import { expect, type Page, test } from "@playwright/test";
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
			<ul class="article-timeline" role="list" aria-label="${en ? "Timeline" : "タイムライン"}">
				<li><strong>10:00</strong> Start</li>
				<li><p><strong>10:15</strong> Finish</p><p>${"detail".repeat(25)}</p></li>
			</ul>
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

async function openArticle(page: Page, en: boolean, compact: boolean) {
	if (compact) await page.setViewportSize({ width: 320, height: 640 });
	await page.goto(en ? `/en${articlePath}` : articlePath);
	// Without JS the site cannot translate a dark OS preference into .dark.
	if (compact) {
		await page.evaluate(() => document.documentElement.classList.add("dark"));
		await expect(page.locator("html")).toHaveClass(/\bdark\b/);
	}
}

for (const en of [false, true]) {
	test(`steps preserve list semantics and leave nested and ordinary lists alone: ${en ? "en" : "ja"}`, async ({
		page,
	}) => {
		await openArticle(page, en, en);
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

	test(`timeline markers follow the theme without hiding event text: ${en ? "en" : "ja"}`, async ({
		page,
	}) => {
		await openArticle(page, en, !en);
		const list = page.locator("[data-list-example]").getByRole("list", {
			name: en ? "Timeline" : "タイムライン",
			exact: true,
		});
		await expect(list.locator("strong")).toHaveText(["10:00", "10:15"]);
		const items = list.getByRole("listitem");
		expect(
			await items.evaluateAll((els) =>
				els.map((el) => {
					const dot = getComputedStyle(el, "::before");
					const time = el.querySelector("strong");
					if (!time) throw new Error("Missing event time");
					const inset =
						Number.parseFloat(dot.insetInlineStart) +
						Number.parseFloat(dot.width);
					return {
						round: dot.borderRadius === "50%",
						accent: dot.backgroundColor === getComputedStyle(time).color,
						line: getComputedStyle(el, "::after").content !== "none",
						clear:
							time.getBoundingClientRect().left -
								el.getBoundingClientRect().left >
							inset,
						fits: el.scrollWidth <= el.clientWidth,
					};
				}),
			),
		).toEqual([
			{ round: true, accent: true, line: true, clear: true, fits: true },
			{ round: true, accent: true, line: false, clear: true, fits: true },
		]);
		await page.emulateMedia({ media: "print" });
		await expect(list).toHaveCSS("list-style-type", "disc");
	});
}
