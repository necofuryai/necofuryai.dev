import { expect, test } from "@playwright/test";
import { articlePath } from "./routes";

// Keep the fixture out of the published articles. The unit tests cover how
// Markdown produces these elements, including the image metadata for RSS.
function sampleImage(alt: string, width: number, height: number) {
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#0369a1"/></svg>`;
	return `<img alt="${alt}" src="data:image/svg+xml,${encodeURIComponent(svg)}">`;
}

test.beforeEach(async ({ page }) => {
	await page.route("**/*", async (route) => {
		const url = new URL(route.request().url());
		if (url.hostname !== "127.0.0.1" && url.hostname !== "localhost")
			return route.abort();
		const path = decodeURI(url.pathname);
		if (path !== articlePath && path !== `/en${articlePath}`)
			return route.continue();
		const response = await route.fetch();
		const fragment = `<section data-test-images>
			<figure class="article-figure">${sampleImage("Build chart", 1200, 600)}
				<figcaption>Figure 1. ${"caption".repeat(16)}</figcaption>
			</figure>
		</section>`;
		const body = (await response.text()).replace(
			/<div [^>]*class="[^"]*\bcustom-md\b[^"]*"[^>]*>/,
			(tag) => tag + fragment,
		);
		await route.fulfill({ response, body });
	});
});

test.afterEach(async ({ page }) => {
	await page.unrouteAll({ behavior: "wait" });
});

test("a captioned image keeps its alt in PhotoSwipe and can be enlarged with the keyboard", async ({
	page,
}) => {
	await page.goto(articlePath);
	const figure = page.locator("[data-test-images] > figure");
	const image = figure.getByRole("img", { name: "Build chart" });
	const button = figure.getByRole("button", {
		name: "画像を拡大 (Build chart)",
	});
	await expect(image).toBeVisible();
	await expect(figure.locator("figcaption")).toContainText("Figure 1.");
	await button.press("Enter");
	const large = page.locator(".pswp__img:not(.pswp__img--placeholder)").last();
	await expect(large).toBeVisible();
	await expect(large).toHaveAttribute("alt", "Build chart");
	await page.keyboard.press("Escape");
	await expect(page.locator(".pswp")).toHaveCount(0);
	await expect(button).toBeFocused();
	await image.click();
	await expect(large).toBeVisible();
});

test.describe("static Markdown images", () => {
	test.use({ javaScriptEnabled: false, viewport: { width: 320, height: 640 } });
	test("long captions wrap below the image without a nonfunctional zoom button", async ({
		page,
	}) => {
		await page.goto(`/en${articlePath}`);
		const figure = page.locator("[data-test-images] > figure");
		await expect(figure.getByRole("button")).toHaveCount(0);
		await expect(figure.locator("figcaption")).toBeVisible();
		expect(
			await figure.evaluate(async (el) => {
				const img = el.querySelector("img");
				const caption = el.querySelector("figcaption");
				if (!img || !caption) throw new Error("Missing figure contents");
				await img.decode();
				const box = img.getBoundingClientRect();
				return {
					below: caption.getBoundingClientRect().top > box.bottom,
					fits: el.scrollWidth <= el.clientWidth && box.right <= innerWidth,
					aspect: box.width / box.height,
				};
			}),
		).toEqual({ below: true, fits: true, aspect: 2 });
	});
});
