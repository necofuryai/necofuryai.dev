import { expect, test } from "@playwright/test";
import { articlePath, firstPost } from "./routes";

test.beforeEach(async ({ page }) => {
	test.skip(!firstPost, "No published post to inspect.");
	await page.route("**/*", (route) => {
		const { hostname } = new URL(route.request().url());
		return hostname === "127.0.0.1" || hostname === "localhost"
			? route.continue()
			: route.abort();
	});
});

test("focus mode centers the existing article and restores the ordinary layout and focus", async ({
	page,
}) => {
	await page.goto(articlePath);
	const start = page.getByRole("button", { name: "集中読書モード" });
	const exit = page.getByRole("button", { name: "通常表示に戻る" });
	const article = page.locator("#post-container .markdown-content");
	const original = await article.elementHandle();
	const chrome = page.locator(
		"#top-row, #banner-wrapper, #sidebar, .post-actions",
	);
	await expect(chrome.filter({ visible: true })).toHaveCount(4);
	await start.press("Enter");
	await expect(exit).toBeFocused();
	await expect(chrome.filter({ visible: true })).toHaveCount(0);
	await expect(page.locator("#post-container h1")).toBeInViewport();
	await expect(page.locator(".license-container a[rel=author]")).toBeVisible();
	await expect(page.locator(".footer:visible")).toContainText("こでびる");
	const layout = await article.evaluate((el) => {
		const rect = el.getBoundingClientRect();
		return {
			width: rect.width,
			center: (rect.left + rect.right) / 2,
			viewport: innerWidth,
		};
	});
	expect(layout.width).toBeLessThanOrEqual(48 * 16);
	expect(layout.center).toBeCloseTo(layout.viewport / 2, 0);
	await page.keyboard.press("Escape");
	await expect(start).toBeFocused();
	await expect(exit).toHaveCount(0);
	await expect(chrome.filter({ visible: true })).toHaveCount(4);
	expect(await original.evaluate((el) => el.isConnected)).toBe(true);
	await original.dispose();
	await expect(page).toHaveURL(articlePath);
});

test("a narrow dark English post keeps a reachable exit and defers Escape to open dialogs", async ({
	page,
}) => {
	await page.emulateMedia({ colorScheme: "dark" });
	await page.setViewportSize({ width: 320, height: 568 });
	await page.goto(`/en${articlePath}`);
	const start = page.getByRole("button", { name: "Focus mode", exact: true });
	await expect(start).toBeInViewport({ ratio: 1 });
	await start.click();
	const exit = page.getByRole("button", { name: "Exit focus mode" });
	await expect(exit).toBeInViewport({ ratio: 1 });
	await expect(page.locator("html")).toHaveClass(/\bdark\b/);
	const body = page.locator("#post-container .markdown-content");
	expect(
		await body.evaluate((el) =>
			Number.parseFloat(getComputedStyle(el).fontSize),
		),
	).toBeGreaterThanOrEqual(16);
	expect(
		await page.evaluate(() => document.documentElement.scrollWidth),
	).toBeLessThanOrEqual(320);
	await page.evaluate(() => {
		const dialog = document.createElement("dialog");
		dialog.textContent = "Details";
		document.body.append(dialog);
		dialog.showModal();
	});
	await page.keyboard.press("Escape");
	await expect(page.getByRole("dialog")).toHaveCount(0);
	await expect(exit).toBeVisible();
	await exit.click();
	await expect(start).toBeVisible();
	await expect(page.locator("#banner-wrapper")).toBeVisible();
});

test("leaving focus mode preserves the line in a long paragraph after the sidebar animates", async ({
	page,
}) => {
	await page.emulateMedia({ reducedMotion: "no-preference" });
	await page.goto(articlePath);
	await page.locator("post-reader button").click();
	const body = page.locator("#post-container .markdown-content");
	await body.evaluate(async (el) => {
		const text = document.createElement("p");
		text.id = "long-paragraph";
		text.textContent =
			"技術記事の途中で表示を切り替えても、同じ位置から読み続けられます。".repeat(
				120,
			);
		el.prepend(text);
		await document.fonts.ready;
		await Promise.allSettled(
			document
				.getAnimations()
				.filter((animation) => animation.effect?.getTiming().iterations === 1)
				.map((animation) => animation.finished),
		);
		const box = text.getBoundingClientRect();
		window.scrollBy({
			top: box.top + box.height / 2 - innerHeight / 3,
			behavior: "instant",
		});
	});
	const line = await page.evaluateHandle(() => {
		const caret = document.caretPositionFromPoint(
			innerWidth / 2,
			innerHeight / 3,
		);
		if (!caret) throw new Error("Expected a line inside the test paragraph");
		const range = document.createRange();
		range.setStart(caret.offsetNode, caret.offset);
		range.collapse(true);
		return range;
	});
	const before = await line.evaluate((r) => r.getBoundingClientRect().top);
	const exit = page.getByRole("button", { name: "通常表示に戻る" });
	await expect(exit).toBeInViewport({ ratio: 1 });
	await exit.click();
	await page.locator("#sidebar").evaluate(async (el) => {
		await Promise.allSettled(
			el.getAnimations().map((animation) => animation.finished),
		);
	});
	await expect(page.locator("#long-paragraph")).toBeFocused();
	expect(
		Math.abs(
			(await line.evaluate((r) => r.getBoundingClientRect().top)) - before,
		),
	).toBeLessThan(2);
	await line.dispose();
});

test("Escape resumes keyboard navigation at the paragraph reached after a heading jump", async ({
	page,
	browserName,
}) => {
	await page.goto(articlePath);
	await page.locator("post-reader button").click();
	await page.locator(".markdown-content").evaluate((body) => {
		const heading = document.createElement("h2");
		heading.tabIndex = -1;
		heading.textContent = "最初の節";
		const text = document.createElement("p");
		text.id = "current-paragraph";
		text.textContent = "いま読んでいる段落です。".repeat(20);
		text.style.marginBlockStart = "200vh";
		const next = document.createElement("button");
		next.textContent = "段落の次の操作";
		next.style.marginBlockEnd = "100vh";
		body.prepend(heading, text, next);
		heading.focus();
		text.scrollIntoView({ block: "center" });
	});
	await page.keyboard.press("Escape");
	const current = page.locator("#current-paragraph");
	await expect(current).toBeFocused();
	await expect(current).toBeInViewport();
	// macOS WebKit includes buttons in keyboard navigation with Option+Tab.
	await page.keyboard.press(
		process.platform === "darwin" && browserName === "webkit"
			? "Alt+Tab"
			: "Tab",
	);
	await expect(
		page.getByRole("button", { name: "段落の次の操作" }),
	).toBeFocused();
	await expect(current).not.toHaveAttribute("tabindex");
});

test("leaving an article through Swup clears focus mode, including after a revisit", async ({
	page,
}) => {
	const errors: string[] = [];
	page.on("pageerror", (error) => errors.push(error.message));
	await page.goto("/archive/");
	await expect(page.locator("html")).toHaveClass(/swup-enabled/);
	await page.evaluate(
		() => (document.documentElement.dataset.samePage = "yes"),
	);
	await page.locator(`main a[href="${articlePath}"]`).first().click();
	for (let visit = 0; visit < 2; visit++) {
		await expect(page.locator("#reading-mode-bar")).toHaveCount(0);
		await page.getByRole("button", { name: "集中読書モード" }).click();
		await expect(page.locator("#reading-mode-bar")).toHaveCount(1);
		await page.locator('.license-container a[rel="author"]').click();
		await expect(page).toHaveURL("/about/");
		await expect(page.locator("#reading-mode-bar, post-reader")).toHaveCount(0);
		await expect(page.locator("html")).not.toHaveAttribute("data-reading-mode");
		await expect(page.locator("#sidebar")).toBeVisible();
		await expect(page.locator("#top-row")).toBeVisible();
		await page.goBack();
		await expect(page).toHaveURL(articlePath);
		await expect(page.locator("html")).toHaveAttribute("data-same-page", "yes");
	}
	expect(errors).toEqual([]);
});

test.describe("without JavaScript", () => {
	test.use({ javaScriptEnabled: false });
	test("posts stay readable without a nonfunctional reading control", async ({
		page,
	}) => {
		await page.goto(articlePath);
		await expect(page.locator("post-reader button")).toBeHidden();
		await expect(
			page.locator("#post-container .markdown-content"),
		).toBeVisible();
		await expect(page.locator("#sidebar")).toBeVisible();
	});
});
