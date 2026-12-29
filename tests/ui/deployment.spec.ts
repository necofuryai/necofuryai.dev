import { expect, type Page, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
	await page.route("**/*", (route) => {
		const { hostname } = new URL(route.request().url());
		return hostname === "127.0.0.1" || hostname === "localhost"
			? route.continue()
			: route.abort();
	});
});

test.afterEach(async ({ page }) => {
	await page.unrouteAll({ behavior: "wait" });
	expect(await page.pageErrors()).toEqual([]);
});

async function openHome(page: Page, path = "/") {
	await page.goto(path);
	await expect(page.locator("html")).toHaveClass(/\bswup-enabled\b/);
	await expect(page.locator("html")).toHaveAttribute("data-site-build", /.+/);
	await page.evaluate(() => {
		document.documentElement.dataset.originalDocument = "true";
	});
}

// Return a different build only to Swup. The browser's document request
// still receives the unmodified production build from the preview server.
async function changeBuild(page: Page, path: string, id: string | null) {
	const requests: string[] = [];
	await page.route(`**${path}`, async (route) => {
		const request = route.request();
		requests.push(request.resourceType());
		if (request.isNavigationRequest()) return route.continue();
		const response = await route.fetch({ maxRedirects: 0 });
		const body = (await response.text()).replace(
			/data-site-build="[^"]+"/,
			id === null ? "" : `data-site-build="${id}"`,
		);
		await route.fulfill({ response, body });
	});
	return requests;
}

test("a Swup visit keeps the stars and back-to-top button styled on older markup", async ({
	page,
}) => {
	await page.setViewportSize({ width: 1600, height: 840 });
	await openHome(page);

	// A tab opened before the components moved has different Astro scope IDs.
	// Swup retains these nodes while replacing the page's stylesheets.
	await page
		.locator("#banner-stars, .back-to-top-wrapper")
		.evaluateAll((roots) => {
			for (const root of roots) {
				for (const node of [root, ...root.querySelectorAll("*")]) {
					for (const name of node.getAttributeNames()) {
						if (name.startsWith("data-astro-cid-")) node.removeAttribute(name);
					}
				}
			}
		});

	await page.locator('#navbar a[aria-label="About"]').click();
	await expect(page.locator("#personal-projects-heading")).toBeAttached();
	await expect(page.locator("html")).toHaveAttribute(
		"data-original-document",
		"true",
	);
	const stars = page.locator("#banner-stars");
	await expect(stars).toHaveCSS("position", "absolute");
	await expect(stars.locator("span:visible").first()).toBeVisible();
	const up = page.locator("#back-to-top-btn");
	await expect(up).toHaveCSS("position", "fixed");
	await expect(up).toBeHidden();
	await page.evaluate(() => window.scrollTo(0, 700));
	await expect(up).toBeInViewport();
	await up.getByRole("button").click();
	await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
});

test("a new build loads a document before Swup swaps the page and preserves history", async ({
	page,
}) => {
	await openHome(page);
	const target = "/about/?from=home#personal-projects-heading";
	const requests = await changeBuild(page, "/about/?from=home", "next");
	await page.evaluate(() => {
		document.addEventListener("astro:before-swap", () => {
			sessionStorage.setItem("mixedBuild", "true");
		});
	});
	const link = page.locator('#navbar a[aria-label="About"]');
	await link.evaluate((node, href) => node.setAttribute("href", href), target);
	await link.click();
	await expect(page.locator("#personal-projects-heading")).toBeAttached();
	await expect(page.locator("html")).not.toHaveAttribute(
		"data-original-document",
	);
	await expect(page).toHaveURL(target);
	await expect(page.locator("#personal-projects-heading")).toBeInViewport();
	expect(requests).toEqual(["fetch", "document"]);
	expect(
		await page.evaluate(() => sessionStorage.getItem("mixedBuild")),
	).toBeNull();
	await page.goBack();
	await expect(page).toHaveURL("/");
	await expect(
		page.locator("main .content-tabs a[aria-current]"),
	).toHaveAttribute("href", "/");
	await page.goForward();
	await expect(page).toHaveURL(target);
	await expect(page.locator("#personal-projects-heading")).toBeAttached();
});

test("a visit before swup:enable also checks the incoming build", async ({
	page,
}) => {
	// Swup accepts clicks before its two animation frames have elapsed.
	await page.addInitScript(() => {
		if (location.pathname === "/") window.requestAnimationFrame = () => 0;
	});
	const requests = await changeBuild(page, "/about/", "next");
	await page.goto("/");
	await page.waitForFunction(() => !!window.swup, undefined, { polling: 20 });
	await page.evaluate(() => {
		document
			.querySelector<HTMLAnchorElement>('#navbar a[aria-label="About"]')
			?.click();
	});
	await expect(page.locator("#personal-projects-heading")).toBeAttached();
	expect(requests).toEqual(["fetch", "document"]);
});

test("a history visit to a build without an ID reloads the correct entry", async ({
	page,
}) => {
	await openHome(page, "/en/");
	await page.locator('main .content-tabs a[href="/en/bits/"]').click();
	await expect(page.locator("main .content-tabs a[aria-current]")).toHaveText(
		"Bits",
	);
	const root = page.locator("html");
	await expect(root).toHaveAttribute("data-original-document", "true");

	const requests = await changeBuild(page, "/en/", null);
	// Hold Swup's idle initialization on the reloaded page. Going forward
	// before it attaches its popstate handler must still restore the content.
	await page.addInitScript(() => {
		if (location.pathname === "/en/") window.requestIdleCallback = () => 0;
	});
	await page.goBack();
	await expect(page).toHaveURL("/en/");
	await expect(root).not.toHaveAttribute("data-original-document");
	expect(requests).toEqual(["fetch", "document"]);
	await page.goForward();
	await expect(page).toHaveURL("/en/bits/");
	await expect(page.locator("main .content-tabs a[aria-current]")).toHaveText(
		"Bits",
	);
});

test("an unversioned tab loads the current document on the first visit", async ({
	page,
}) => {
	await openHome(page);
	await page.evaluate(() =>
		document.documentElement.removeAttribute("data-site-build"),
	);
	await page.locator('main .content-tabs a[href="/bits/"]').click();
	await expect(page.locator("main .content-tabs a[aria-current]")).toHaveText(
		"Bits",
	);
	const root = page.locator("html");
	await expect(root).not.toHaveAttribute("data-original-document");
	await expect(root).toHaveAttribute("data-site-build", /.+/);
});
