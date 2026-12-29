import { createMarkdownProcessor } from "@astrojs/markdown-remark";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { rehypeTables } from "../../src/plugins/rehype-tables.mjs";
import { articlePath } from "./routes";

// Inject generated Markdown into the real article shell, without publishing samples.
const processor = createMarkdownProcessor({
	syntaxHighlight: false,
	rehypePlugins: [rehypeTables],
});
const source = [
	"| Service | Function | Region | Architecture | Memory | Timeout |",
	"| :--- | --- | --- | :---: | ---: | ---: |",
	"| Lambda | `getPublishedPosts` | ap-northeast-1 | arm64 | 256 MB | 3s |",
	"| Lambda | `getRelatedPosts` | us-east-1 | x86_64 | 128 MB | 10s |",
	"",
	"| ID | Name |",
	"| --- | --- |",
	"| 1 | [About](/about/) |",
].join("\n");
const tables = "[data-test-tables] scroll-table";

test.beforeEach(async ({ page }) => {
	await page.route("**/*", async (route) => {
		const url = new URL(route.request().url());
		if (url.hostname !== "127.0.0.1" && url.hostname !== "localhost")
			return route.abort();
		const path = decodeURI(url.pathname);
		if (path !== articlePath && path !== `/en${articlePath}`)
			return route.continue();
		const response = await route.fetch();
		const prefix = path.startsWith("/en/") ? "en/" : "";
		const { code } = await (await processor).render(source, {
			fileURL: new URL(`file:///src/content/posts/${prefix}example.md`),
		});
		const body = (await response.text()).replace(
			/<div [^>]*class="[^"]*\bcustom-md\b[^"]*"[^>]*>/,
			(tag) =>
				`${tag}<section data-test-tables>${code}<a href="/${prefix}archive/">Test archive</a></section>`,
		);
		await route.fulfill({ response, body });
	});
});

test.afterEach(async ({ page }) => {
	await page.unrouteAll({ behavior: "wait" });
});

async function scrollToLastColumn(page: Page, viewport: Locator) {
	await viewport.scrollIntoViewIfNeeded();
	await viewport.focus();
	await expect(viewport).toBeFocused();
	// WebKit needs a paint while the arrow is held for native scrolling.
	await page.keyboard.down("ArrowRight");
	try {
		await expect
			.poll(() => viewport.evaluate((el) => el.scrollLeft))
			.toBeGreaterThan(0);
	} finally {
		await page.keyboard.up("ArrowRight");
	}
	expect(
		await viewport.evaluate((el) => {
			el.scrollLeft = el.scrollWidth;
			const last = el
				.querySelector("tr th:last-child")
				?.getBoundingClientRect();
			const box = el.getBoundingClientRect();
			return (
				last &&
				last.left >= box.left &&
				last.right <= box.right + 1 &&
				box.right <= innerWidth
			);
		}),
	).toBe(true);
}

test("only overflowing tables get a hint and a keyboard stop as the article resizes", async ({
	page,
}) => {
	await page.goto(articlePath);
	const cards = page.locator(tables);
	const wide = cards.first();
	const viewport = wide.getByRole("group", { name: "表 1" });
	const hint = wide.getByText("横にスクロール");
	await expect(cards).toHaveCount(2);
	await expect(viewport).not.toHaveAttribute("tabindex", "0");
	await expect(hint).toBeHidden();
	await expect(
		wide.getByRole("columnheader", { name: "Architecture" }),
	).toHaveCSS("text-align", "center");
	await expect(wide.getByRole("cell", { name: "256 MB" })).toHaveCSS(
		"text-align",
		"right",
	);
	const header = wide.getByRole("columnheader").first();
	const stripes = await wide
		.locator("tbody tr")
		.evaluateAll((rows) =>
			rows.map((row) => getComputedStyle(row).backgroundColor),
		);
	expect(stripes[0]).not.toBe(stripes[1]);
	const light = await header.evaluate(
		(el) => getComputedStyle(el).backgroundColor,
	);
	await page.locator("html").evaluate((el) => el.classList.add("dark"));
	await expect(header).not.toHaveCSS("background-color", light);
	await page.setViewportSize({ width: 320, height: 720 });
	await expect(hint).toBeVisible();
	await expect(viewport).toHaveAttribute("tabindex", "0");
	await expect(cards.last().getByRole("group")).not.toHaveAttribute(
		"tabindex",
		"0",
	);
	await scrollToLastColumn(page, viewport);
	await page.setViewportSize({ width: 1280, height: 720 });
	await expect(hint).toBeHidden();
	await expect(viewport).not.toHaveAttribute("tabindex", "0");
});

test("English tables work again after Swup navigation", async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 760 });
	await page.goto(`/en${articlePath}`);
	await expect(page.locator("html")).toHaveClass(/swup-enabled/);
	await page.evaluate(
		() => (document.documentElement.dataset.tableVisit = "same"),
	);
	await page.getByRole("link", { name: "Test archive" }).click();
	await expect(page.locator(tables)).toHaveCount(0);
	await page.goBack();
	await expect(page.locator("html")).toHaveAttribute(
		"data-table-visit",
		"same",
	);
	const card = page.locator(tables).first();
	await expect(card.getByText("Scroll horizontally")).toBeVisible();
	await scrollToLastColumn(page, card.getByRole("group", { name: "Table 1" }));
});

test.describe("static Markdown tables", () => {
	test.use({ javaScriptEnabled: false, viewport: { width: 320, height: 720 } });
	test("the last column stays reachable without JavaScript and print fits all columns", async ({
		page,
	}) => {
		await page.goto(articlePath);
		const card = page.locator(tables).first();
		const viewport = card.getByRole("group", { name: "表 1" });
		await expect(viewport).toHaveAttribute("tabindex", "0");
		await expect(viewport).toHaveCSS("overflow-x", "auto");
		await scrollToLastColumn(page, viewport);
		await page.locator("html").evaluate((el) => el.classList.add("dark"));
		await page.emulateMedia({ media: "print" });
		await expect(card.locator(".table-hint")).toBeHidden();
		await expect(card.locator("th").first()).toHaveCSS(
			"color",
			"rgb(17, 17, 17)",
		);
		expect(
			await viewport.evaluate((el) => el.scrollWidth - el.clientWidth),
		).toBeLessThanOrEqual(1);
	});
});
