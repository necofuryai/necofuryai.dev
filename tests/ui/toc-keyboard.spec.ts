import { expect, type Page, test } from "@playwright/test";
import { articlePath, firstPost } from "./routes";

test.use({ viewport: { width: 1728, height: 900 } });

test.beforeEach(async ({ page }) => {
	test.skip(!firstPost?.ja?.heading, "No published post with a heading.");
	await page.route("**/*", (route) => {
		const { hostname } = new URL(route.request().url());
		return hostname === "127.0.0.1" || hostname === "localhost"
			? route.continue()
			: route.abort();
	});
});

async function showContents(page: Page) {
	await page.evaluate(() =>
		window.scrollTo({
			top: document.documentElement.scrollHeight,
			behavior: "instant",
		}),
	);
	const toc = page.locator("#toc-wrapper");
	await expect(toc).toHaveJSProperty("inert", false);
	await expect(toc).toHaveCSS("opacity", "1");
}

test("Home from a wide TOC link keeps keyboard focus visible in the article", async ({
	page,
	browserName,
}) => {
	const tab =
		process.platform === "darwin" && browserName === "webkit"
			? "Alt+Tab"
			: "Tab";
	await page.goto(articlePath);
	await showContents(page);
	await page.locator("#back-to-top-btn button").focus();
	await page.keyboard.press(tab);
	const link = page.locator("#toc a").first();
	await expect(link).toBeFocused();
	await expect(link).toBeInViewport({ ratio: 1 });

	await page.keyboard.press("Home");
	await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
	await expect(page.locator("#toc-wrapper")).toHaveAttribute("inert");
	const main = page.locator("main");
	await expect(main).toBeFocused();
	await expect(main).toBeInViewport();
	await expect(main).toHaveCSS("outline-style", "solid");
	await page.keyboard.press(tab);
	await expect(page.locator("main :focus")).toBeInViewport();
});

async function waitForSwupEvent(
	page: Page,
	event: "swup:scroll:end" | "swup:visit:end",
	action: () => Promise<unknown>,
) {
	const pending = await page.evaluateHandle(
		(name) => ({
			ended: new Promise<void>((resolve) =>
				document.addEventListener(name, () => resolve(), { once: true }),
			),
		}),
		event,
	);
	try {
		await action();
		await pending.evaluate(({ ended }) => ended);
	} finally {
		await pending.dispose();
	}
}

test("Swup keeps the wide TOC inert through the transition and until the banner scrolls away", async ({
	page,
}) => {
	await page.emulateMedia({ reducedMotion: "no-preference" });
	await page.goto(articlePath);
	await expect(page.locator("html")).toHaveClass(/swup-enabled/);
	await showContents(page);
	const toc = page.locator("#toc-wrapper");
	let inertDuringVisit = false;
	await page.route("**/about/", async (route) => {
		inertDuringVisit = await toc.evaluate((el) =>
			el.matches(".toc-not-ready[inert]"),
		);
		await route.continue();
	});
	// scrollY can round to zero while Swup still has frames left to scroll.
	// Wait for the animation itself before changing the history entry.
	await waitForSwupEvent(page, "swup:scroll:end", () =>
		page.locator('#navbar a[aria-label="About"]').dispatchEvent("click"),
	);
	await expect(page.locator("#personal-projects-heading")).toBeAttached();
	expect(inertDuringVisit).toBe(true);
	await expect(toc).not.toHaveClass(/toc-not-ready/);
	await expect(toc).toHaveAttribute("inert");
	await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);

	// History navigation can replace #toc before Swup restores scroll and focus.
	await waitForSwupEvent(page, "swup:visit:end", () => page.goBack());
	await expect(page).toHaveURL(articlePath);
	const link = page.locator("#toc a").first();
	await expect(link).toBeAttached();
	await expect(toc).not.toHaveClass(/toc-not-ready/);
	await showContents(page);
	await link.focus();
	await expect(link).toBeFocused();
});

test.describe("static navigation", () => {
	test.use({ javaScriptEnabled: false });

	test("the hidden wide TOC cannot take focus without JavaScript", async ({
		page,
	}) => {
		await page.goto(articlePath);
		await expect(page.locator("#toc-wrapper")).toHaveCSS("opacity", "0");
		const link = page.locator("#toc a").first();
		await link.evaluate((el) => el.focus());
		await expect(link).not.toBeFocused();
	});
});
