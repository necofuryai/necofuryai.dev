import { createMarkdownProcessor } from "@astrojs/markdown-remark";
import { expect, test } from "@playwright/test";
import { remarkMermaid } from "../../src/plugins/remark-mermaid.mjs";
import { articlePath } from "./routes";

// Render real SVG images without adding a fixture to published articles.
const source = `~~~mermaid
flowchart LR
    accTitle: Deploy
    accDescr: Publish after a successful build
    A[Build] --> B{Test} --> C[Publish]
~~~

~~~mermaid
sequenceDiagram
    Reader->>CDN: Request
    CDN-->>Reader: HTML
~~~`;
const processor = createMarkdownProcessor({
	syntaxHighlight: false,
	remarkPlugins: [remarkMermaid],
});
const diagrams = "[data-test-mermaid] .mermaid-diagram";

test.beforeEach(async ({ page }) => {
	await page.route("**/*", async (route) => {
		const url = new URL(route.request().url());
		if (url.hostname !== "127.0.0.1" && url.hostname !== "localhost")
			return route.abort();
		const path = decodeURI(url.pathname);
		if (path !== articlePath && path !== `/en${articlePath}`)
			return route.continue();
		const response = await route.fetch();
		const { code } = await (await processor).render(source, {
			fileURL: new URL(
				`file:///src/content/posts/${path.startsWith("/en/") ? "en/" : ""}sample.md`,
			),
		});
		const body = (await response.text()).replace(
			/<div [^>]*class="[^"]*\bcustom-md\b[^"]*"[^>]*>/,
			(tag) => `${tag}<section data-test-mermaid>${code}</section>`,
		);
		await route.fulfill({ response, body });
	});
});

test.afterEach(async ({ page }) => {
	await page.unrouteAll({ behavior: "wait" });
});

test("Mermaid keeps one visible image and zoom control across theme changes", async ({
	page,
}) => {
	await page.goto(articlePath);
	const card = page.locator(diagrams).first();
	const image = card.getByRole("img");
	const zoom = card.getByRole("button", { name: /画像を拡大/ });
	await expect(image).toHaveClass("mermaid-light");
	await expect(zoom).toBeVisible();
	const height = await card.evaluate((el) => el.clientHeight);
	await page.locator("html").evaluate((el) => el.classList.add("dark"));
	await expect(image).toHaveClass("mermaid-dark");
	expect(await card.evaluate((el) => el.clientHeight)).toBe(height);
	await zoom.press("Enter");
	const large = page.locator(".pswp__img:not(.pswp__img--placeholder)").last();
	await expect(large).toBeVisible();
	expect(await large.getAttribute("src")).toBe(await image.getAttribute("src"));
	await expect(large).toHaveAttribute(
		"alt",
		"Publish after a successful build",
	);
	await page.keyboard.press("Escape");
	await expect(zoom).toBeFocused();
});

test("Mermaid sources open independently after an English Swup visit", async ({
	page,
}) => {
	await page.goto(`/en${articlePath}`);
	await expect(page.locator("html")).toHaveClass(/swup-enabled/);
	await page.evaluate(
		() => (document.documentElement.dataset.mermaidVisit = "same"),
	);
	await page.locator('#navbar a[href="/en/archive/"]:visible').click();
	const cards = page.locator(diagrams);
	await expect(cards).toHaveCount(0);
	await page.goBack();
	await expect(page.locator("html")).toHaveAttribute(
		"data-mermaid-visit",
		"same",
	);
	await expect(cards).toHaveCount(2);
	await expect(
		cards.getByRole("button", { name: /Enlarge image/ }),
	).toHaveCount(2);
	await cards.first().getByText("Mermaid source").press("Enter");
	await expect(cards.first().locator("code")).toContainText("A[Build]");
	await expect(cards.last().locator("code")).toBeHidden();
});

test.describe("static Mermaid", () => {
	test.use({ javaScriptEnabled: false, viewport: { width: 320, height: 640 } });
	test("diagrams fit narrow screens without JavaScript and print in light mode", async ({
		page,
	}) => {
		await page.goto(articlePath);
		const cards = page.locator(diagrams);
		await expect(cards.getByRole("button")).toHaveCount(0);
		await page.locator("html").evaluate((el) => el.classList.add("dark"));
		for (const card of await cards.all()) {
			const image = card.getByRole("img");
			await expect(image).toHaveClass("mermaid-dark");
			expect(
				await image.evaluate(async (img) => {
					if (!(img instanceof HTMLImageElement)) return false;
					await img.decode();
					const box = img.getBoundingClientRect();
					return (
						box.width > 0 &&
						box.height > 0 &&
						box.left >= 0 &&
						box.right <= innerWidth
					);
				}),
			).toBe(true);
		}
		await cards.first().getByText("Mermaid のソース").click();
		await expect(cards.first().locator("code")).toBeVisible();
		await page.emulateMedia({ media: "print" });
		await expect(cards.locator("img.mermaid-light:visible")).toHaveCount(2);
		await expect(cards.first().locator("figcaption")).toHaveCSS(
			"color",
			"rgb(15, 20, 28)",
		);
		await expect(
			cards.locator("img.mermaid-dark:visible, details:visible"),
		).toHaveCount(0);
	});
});
