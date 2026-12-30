import { expect, type Page, test } from "@playwright/test";
import { articlePath, firstPost } from "./routes";

// Supply a long article and its matching wide TOC even when all published
// posts are short. Keep the real template, bundle, and Swup lifecycle.
async function serveArticle(page: Page, count = 12) {
	await page.route("**/*", async (route) => {
		const url = new URL(route.request().url());
		if (url.hostname !== "127.0.0.1" && url.hostname !== "localhost")
			return route.abort();
		const path = decodeURI(url.pathname);
		if (path !== articlePath && path !== `/en${articlePath}`)
			return route.continue();

		const response = await route.fetch();
		const sections = Array.from({ length: count }, (_, i) => {
			const title = path.startsWith("/en/")
				? `Section ${i + 1}`
				: `手順 ${i + 1}`;
			return {
				title: i === 2 ? "CloudFormation".repeat(5) : title,
				id: title.replace(" ", "-"),
			};
		});
		const content = sections
			.map(
				({ title, id }) =>
					`<section style="min-height:100vh"><h2 id="${id}">${title}</h2></section>`,
			)
			.join("");
		const links = sections
			.map(
				({ title, id }, index) =>
					`<a href="#${id}" class="flex"><div>${index + 1}</div><div class="text-muted">${title}</div></a>`,
			)
			.join("");
		const html = (await response.text())
			.replace(
				/<div [^>]*class="[^"]*\bcustom-md\b[^"]*"[^>]*>/,
				(tag) => tag + content,
			)
			.replace(
				/(<template data-floating-toc[^>]*>[\s\S]*?<\/template>)[\s\S]*?(?=<div id="active-indicator")/,
				`$1${links}`,
			);
		await route.fulfill({ response, body: html });
	});
}

test.beforeEach(() => {
	test.skip(!firstPost, "No published article to supply the page shell.");
});

test.afterEach(async ({ page }) => {
	await page.unrouteAll({ behavior: "wait" });
});

test("the floating TOC needs two eligible headings and is absent outside posts", async ({
	page,
}) => {
	await serveArticle(page, 1);
	await page.goto(articlePath);
	await expect(page.locator("#toc a")).toHaveCount(1);
	await expect(page.locator("#toc a")).toHaveClass(/\bvisible\b/);
	await expect(page.locator(".floating-toc")).toHaveCount(0);
	await page.goto("/about/");
	await expect(page.locator(".floating-toc")).toHaveCount(0);
});

test("focus mode docks the TOC in its toolbar and gives the first Escape to the panel", async ({
	page,
}) => {
	await serveArticle(page);
	await page.setViewportSize({ width: 1600, height: 900 });
	await page.goto(articlePath);
	const trigger = page.getByRole("button", { name: "目次", exact: true });
	const panel = page.getByRole("navigation", { name: "この記事の目次" });
	const bar = page.locator("#reading-mode-bar");
	await page.getByRole("button", { name: "集中読書モード" }).click();
	await expect(bar.locator(".toc-trigger")).toBeInViewport();
	await expect(page.locator("#toc a").first()).toBeHidden();
	await trigger.click();
	await expect(panel).toBeInViewport({ ratio: 1 });
	await page.keyboard.press("Escape");
	await expect(panel).toBeHidden();
	await expect(trigger).toBeFocused();
	await expect(bar).toBeVisible();

	await page.setViewportSize({ width: 320, height: 568 });
	await trigger.click();
	await expect(panel).toBeInViewport({ ratio: 1 });
	await panel.getByRole("link", { name: "手順 10", exact: true }).click();
	const heading = page.locator("#手順-10");
	await expect(heading).toBeFocused();
	await expect(panel).toBeHidden();
	await expect(page).toHaveURL(
		`${articlePath}#${encodeURIComponent("手順-10")}`,
	);
	expect(
		await heading.evaluate((el) => el.getBoundingClientRect().top),
	).toBeGreaterThanOrEqual(57);
	await page.keyboard.press("Escape");
	await expect(bar).toHaveCount(0);
	await expect(page.locator("body > .floating-toc")).toHaveCount(1);
	await expect(heading).toBeInViewport();
	await expect(heading).toBeFocused();
	await page.setViewportSize({ width: 1600, height: 900 });
	await expect(page.locator(".floating-toc")).toHaveCount(0);
	await expect(page.locator("#toc a").first()).toBeVisible();
	await expect(page.locator("#active-indicator")).not.toHaveCSS(
		"height",
		"0px",
	);
});

test("Back from another page restores the article after a focus mode TOC jump", async ({
	page,
}) => {
	await serveArticle(page);
	await page.goto(articlePath);
	await expect(page.locator("html")).toHaveClass(/swup-enabled/);
	await page.getByRole("button", { name: "集中読書モード" }).click();
	await page.getByRole("button", { name: "目次", exact: true }).click();
	await page
		.locator("#post-toc-panel")
		.getByRole("link", { name: "手順 10", exact: true })
		.click();
	const section = `${articlePath}#${encodeURIComponent("手順-10")}`;
	await expect(page).toHaveURL(section);
	await expect(page.locator("#手順-10:target")).toBeFocused();
	await page.locator('.license-container a[rel="author"]').click();
	await expect(
		page.getByRole("heading", { level: 1, name: "About" }),
	).toBeVisible();
	await page.goBack();
	await expect(page).toHaveURL(section);
	await expect(page.locator("#post-container h1")).toBeVisible();
	await expect(page.locator("#reading-mode-bar")).toHaveCount(0);
	await page.goBack();
	await expect(page).toHaveURL(articlePath);
});

test("mobile TOC follows Japanese fragments, supports Escape and returns to the current section", async ({
	page,
}) => {
	await serveArticle(page);
	await page.setViewportSize({ width: 375, height: 667 });
	await page.goto(articlePath);
	await expect(page.locator("html")).toHaveClass(/swup-enabled/);
	const trigger = page.getByRole("button", { name: "目次", exact: true });
	const toc = page.getByRole("navigation", { name: "この記事の目次" });
	await expect(trigger).toBeInViewport({ ratio: 1 });
	await expect(page.locator("#toc")).toBeHidden();
	await trigger.press("Enter");
	await expect(toc).toBeVisible();
	await expect(toc.getByRole("link")).toHaveCount(12);
	await expect(toc.locator("a[aria-current=location]")).toBeFocused();
	await page.keyboard.press("Escape");
	await expect(toc).toBeHidden();
	await expect(trigger).toBeFocused();
	await trigger.click();
	await toc.getByRole("link", { name: "手順 10", exact: true }).click();
	await expect(toc).toBeHidden();
	await expect(page).toHaveURL(
		`${articlePath}#${encodeURIComponent("手順-10")}`,
	);
	const heading = page.locator("#手順-10");
	await expect(heading).toBeFocused();
	await expect(heading).toBeInViewport({ ratio: 1 });
	expect(
		await heading.evaluate((el) => el.getBoundingClientRect().top),
	).toBeGreaterThanOrEqual(63);
	await trigger.click();
	const current = toc.locator("a[aria-current=location]");
	await expect(current).toHaveAttribute("href", "#手順-10");
	await expect(current).toBeInViewport({ ratio: 1 });
	await toc.getByRole("button", { name: "目次を閉じる" }).click();
	await expect(toc).toBeHidden();
	await trigger.click();
	await page.mouse.click(8, 100);
	await expect(toc).toBeHidden();
	await page.goBack();
	await expect(page).toHaveURL(articlePath);
});

test("English TOC fits a narrow dark viewport and hands off to the wide TOC on resize", async ({
	page,
}) => {
	await serveArticle(page);
	await page.setViewportSize({ width: 320, height: 640 });
	await page.emulateMedia({ colorScheme: "dark" });
	await page.goto(`/en${articlePath}`);
	const trigger = page.getByRole("button", { name: "Contents", exact: true });
	const panel = page.getByRole("navigation", { name: "On this page" });
	await trigger.click();
	await expect(panel).toBeInViewport({ ratio: 1 });
	const labelColor = await panel
		.locator(".toc-header span")
		.evaluate((el) => getComputedStyle(el).color);
	await expect(panel.locator("a").nth(1).locator("div").last()).toHaveCSS(
		"color",
		labelColor,
	);
	await expect(panel.getByRole("link").nth(2)).toHaveText(/CloudFormation/);
	expect(
		await panel
			.locator(".toc-links")
			.evaluate((el) => el.scrollWidth - el.clientWidth),
	).toBeLessThanOrEqual(0);
	await page.setViewportSize({ width: 667, height: 320 });
	await expect(panel).toBeInViewport({ ratio: 1 });
	await expect(
		panel.getByRole("button", { name: "Close contents" }),
	).toBeInViewport({ ratio: 1 });
	await page.setViewportSize({ width: 1536, height: 840 });
	await expect(page.locator(".floating-toc")).toHaveCount(0);
	await page.locator("#Section-2").scrollIntoViewIfNeeded();
	await expect(page.locator("#toc a").first()).toBeVisible();
	await page.setViewportSize({ width: 1535, height: 840 });
	await expect(trigger).toBeVisible();
	await expect(panel).toBeHidden();
	await expect(page.locator("#toc")).toBeHidden();
	await trigger.click();
	await expect(panel).toBeVisible();
});

test("keyboard focus stays clear of the fade at the edge of a long wide TOC", async ({
	page,
	browserName,
}) => {
	await serveArticle(page, 24);
	await page.setViewportSize({ width: 1728, height: 720 });
	await page.goto(`/en${articlePath}`);
	await expect(page.locator("html")).toHaveClass(/swup-enabled/);
	await page.locator("#Section-2").scrollIntoViewIfNeeded();
	await expect(page.locator("#toc-wrapper")).not.toHaveAttribute("inert");
	await expect(page.locator('#toc a[href="#Section-2"]')).toHaveClass(
		/\bvisible\b/,
	);
	const scroller = page.locator("#toc-inner-wrapper");
	const links = scroller.getByRole("link");
	await expect(links).toHaveCount(24);
	await expect(scroller).not.toHaveCSS("mask-image", "none");
	await links.nth(22).focus();
	await expect(links.nth(22)).toBeFocused();
	await page.keyboard.press(
		process.platform === "darwin" && browserName === "webkit"
			? "Alt+Tab"
			: "Tab",
	);
	await expect(links.last()).toBeFocused();
	await expect(links.last()).toBeInViewport({ ratio: 1 });
	await expect(links.last()).toHaveCSS("outline-style", "solid");
	await expect(scroller).toHaveCSS("mask-image", "none");

	// Changing the current section must not scroll the focused link out of view.
	await page.locator("#Section-4").scrollIntoViewIfNeeded();
	await expect(links.nth(3)).toHaveClass(/\bvisible\b/);
	await expect(links.last()).toBeFocused();
	await expect(links.last()).toBeInViewport({ ratio: 1 });
	await page.locator("main").focus();
	await expect(scroller).not.toHaveCSS("mask-image", "none");
});

test("the wide TOC indicator follows the same section across resizes without scrolling", async ({
	page,
}) => {
	await serveArticle(page);
	await page.setViewportSize({ width: 1535, height: 840 });
	await page.goto(`/en${articlePath}`);
	await expect(page.locator(".toc-trigger")).toBeVisible();
	const active = page.locator('#toc a[href="#Section-4"]');
	// Keep the same section in view so no intersection change can mask a
	// stale measurement. The link wraps only at the narrower sidebar width.
	await active.locator(".text-muted").evaluate((label) => {
		label.textContent = "Comparing cold and warm starts";
	});
	await page.locator("#Section-4").evaluate((heading) => {
		const section = heading.closest("section");
		if (!section) throw new Error("Missing section");
		section.style.minHeight = "150vh";
		section.scrollIntoView({ block: "center", behavior: "instant" });
	});
	await expect(active).toHaveClass(/\bvisible\b/);
	await expect(active).toBeHidden();

	const indicator = page.locator("#active-indicator");
	for (const width of [1536, 2048]) {
		await page.setViewportSize({ width, height: 840 });
		await expect(active).toBeInViewport({ ratio: 1 });
		const link = await active.boundingBox();
		if (!link) throw new Error("Missing TOC link");
		await expect
			.poll(async () => {
				const box = await indicator.boundingBox();
				return box && [box.y, box.height];
			})
			.toEqual([link.y, link.height]);
	}
});

test("the floating TOC remembers a fragment below the scroll margin at the end of a post", async ({
	page,
}) => {
	await serveArticle(page);
	await page.setViewportSize({ width: 1024, height: 1366 });
	await page.goto(`/en${articlePath}`);
	const trigger = page.getByRole("button", { name: "Contents", exact: true });
	const panel = page.getByRole("navigation", { name: "On this page" });
	const last = page.locator("#Section-12");
	// Place the last heading near the end of the document so scrolling is clamped.
	await last.evaluate((heading) => {
		const section = heading.closest("section");
		if (!section) throw new Error("No section");
		section.style.minHeight = "0";
	});
	await trigger.click();
	await panel.getByRole("link").last().click();
	await expect(last).toBeFocused();
	expect(
		await last.evaluate(
			(el) =>
				el.getBoundingClientRect().top >
				Number.parseFloat(getComputedStyle(el).scrollMarginTop),
		),
	).toBe(true);
	await trigger.click();
	await expect(panel.locator("[aria-current=location]")).toHaveAttribute(
		"href",
		"#Section-12",
	);
});

test("Swup removes the floating TOC with the article and restores just one on return", async ({
	page,
}) => {
	await serveArticle(page);
	await page.goto("/archive/");
	await expect(page.locator("html")).toHaveClass(/swup-enabled/);
	expect(
		await page.evaluate(() => Boolean(customElements.get("table-of-contents"))),
	).toBe(false);
	await page
		.locator("html")
		.evaluate((el) => el.setAttribute("data-original", "yes"));
	await page.locator(`main a[href="${articlePath}"]`).first().click();
	await expect(page.locator("html")).toHaveAttribute("data-original", "yes");
	const trigger = page.getByRole("button", { name: "目次", exact: true });
	await trigger.click();
	await page.locator('#navbar a[aria-label="About"]').click();
	await expect(page).toHaveURL("/about/");
	await expect(page.locator(".floating-toc")).toHaveCount(0);
	await page.goBack();
	await expect(page).toHaveURL(articlePath);
	await expect(page.locator("html")).toHaveAttribute("data-original", "yes");
	await expect(trigger).toHaveCount(1);
	await trigger.click();
	await expect(
		page.getByRole("navigation", { name: "この記事の目次" }),
	).toBeVisible();
});
