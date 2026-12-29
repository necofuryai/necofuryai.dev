import { expect, test } from "@playwright/test";
import { articlePath } from "./routes";

// Keep the fixture out of the published articles. The unit tests cover how
// Markdown produces these elements, including the image metadata for RSS.
function sampleImage(alt: string, width: number, height: number) {
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#0369a1"/></svg>`;
	return `<img alt="${alt}" src="data:image/svg+xml,${encodeURIComponent(svg)}">`;
}

function grid(size: number) {
	const figures = Array.from({ length: size }, (_, i) => {
		const image =
			i % 2
				? sampleImage(`Chart ${i}`, 600, 900)
				: sampleImage(`Chart ${i}`, 960, 480);
		return `<figure class="article-figure">${image}${i === 0 ? "<figcaption>Before</figcaption>" : ""}</figure>`;
	});
	return `<div class="article-image-grid">${figures.join("")}</div>`;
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
			${grid(2)}${grid(3)}${grid(4)}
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

test("a page without article images skips the lightbox until a Swup visit needs it", async ({
	page,
}) => {
	const modules: string[] = [];
	page.on("request", (request) => {
		const name = new URL(request.url()).pathname;
		if (/\/(image-lightbox|photoswipe\.esm)\./.test(name)) modules.push(name);
	});
	await page.goto("/archive/");
	await expect(page.locator("html")).toHaveClass(/swup-enabled/);
	expect(modules).toEqual([]);

	// This test's image fixture is served only for articlePath.
	await page.locator(`a[href="${articlePath}"]:visible`).first().click();
	await expect(
		page.locator("[data-test-images] .figure-zoom").first(),
	).toBeAttached();
	expect(modules).toHaveLength(1);
	expect(modules[0]).toContain("/image-lightbox.");
	await page.locator("[data-test-images] img").first().click();
	await expect(page.locator(".pswp")).toBeVisible();
	expect(modules.at(-1)).toContain("/photoswipe.esm.");
});

test("clicking a figure during the lightbox download opens it once", async ({
	page,
}) => {
	const release = Promise.withResolvers<void>();
	const start = page.waitForRequest("**/_astro/image-lightbox.*.js");
	await page.route("**/_astro/image-lightbox.*.js", async (route) => {
		await release.promise;
		await route.fallback();
	});
	try {
		await page.goto(articlePath);
		await start;
		await page.getByRole("img", { name: "Build chart" }).click();
		await expect(page.locator(".pswp")).toHaveCount(0);
	} finally {
		release.resolve();
	}
	await expect(page.locator(".pswp")).toHaveCount(1);
	await expect(page.locator(".pswp")).toHaveCSS("position", "fixed");
	await page.keyboard.press("Escape");
	await expect(page.locator(".pswp")).toHaveCount(0);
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

test("a grid keeps working across Swup visits in English", async ({ page }) => {
	await page.goto(`/en${articlePath}`);
	await expect(page.locator("html")).toHaveClass(/swup-enabled/);
	await page.evaluate(
		() => (document.documentElement.dataset.imagesVisit = "same"),
	);
	const grid = page.locator("[data-test-images] .article-image-grid").first();
	await page.locator('#navbar a[href="/en/archive/"]:visible').click();
	await expect(grid).toHaveCount(0);
	await page.goBack();
	await expect(page.locator("html")).toHaveAttribute(
		"data-images-visit",
		"same",
	);
	await expect(grid.getByRole("button")).toHaveCount(2);
	const button = grid.getByRole("button", { name: "Enlarge image (Chart 1)" });
	await button.press("Enter");
	await expect(
		page.locator(".pswp__img:not(.pswp__img--placeholder)").last(),
	).toHaveAttribute("alt", "Chart 1");
	await expect(page.locator(".pswp")).toHaveCSS("position", "fixed");
	await page.keyboard.press("Escape");
	await expect(button).toBeFocused();
});

test.describe("static Markdown images", () => {
	test.use({ javaScriptEnabled: false, viewport: { width: 320, height: 640 } });

	test("grids adapt to the article width and keep the original aspect ratios and order", async ({
		page,
	}) => {
		await page.goto(articlePath);
		const grids = page.locator("[data-test-images] .article-image-grid");
		await expect(grids).toHaveCount(3);
		await expect(grids.getByRole("button")).toHaveCount(0);
		const columns = () =>
			grids.evaluateAll((els) =>
				els.map((el) => {
					const boxes = Array.from(el.children, (figure) =>
						figure.getBoundingClientRect(),
					);
					return boxes.filter((r) => r.top === boxes[0].top).length;
				}),
			);
		for (const [width, counts] of [
			[320, [1, 1, 1]],
			[768, [2, 3, 2]],
			[1280, [2, 3, 4]],
		] as const) {
			await page.setViewportSize({ width, height: 720 });
			await expect.poll(columns).toEqual(counts);
			const images = await grids
				.last()
				.locator("img")
				.evaluateAll((els) =>
					els.map((image) => {
						const box = image.getBoundingClientRect();
						return [
							image.getAttribute("alt"),
							box.width / box.height,
							box.left >= 0 && box.right <= innerWidth,
						];
					}),
				);
			expect(images.map(([alt]) => alt)).toEqual([
				"Chart 0",
				"Chart 1",
				"Chart 2",
				"Chart 3",
			]);
			for (const [index, [, ratio, fits]] of images.entries()) {
				expect(fits).toBe(true);
				expect(ratio).toBeCloseTo(index % 2 ? 2 / 3 : 2, 2);
			}
		}
		await page.emulateMedia({ media: "print" });
		await expect.poll(columns).toEqual([1, 1, 1]);
	});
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
