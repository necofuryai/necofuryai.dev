import { expect } from "@playwright/test";
import { test } from "./bit-fixture";
import {
	articlePath,
	bits,
	bitUrl,
	firstPost,
	locales,
	posts,
	postUrl,
} from "./routes";

test("legacy links are cleaned before analytics without loading a comment widget", async ({
	page,
}) => {
	const outgoing: string[] = [];
	page.on("request", (request) => {
		const url = new URL(request.url());
		if (["giscus.app", "api.github.com"].includes(url.hostname))
			outgoing.push(url.hostname);
	});
	await page.route(
		(url) => url.hostname === "127.0.0.1" && url.pathname === articlePath,
		async (route) => {
			const response = await route.fetch({ maxRedirects: 0 });
			const body = (await response.text()).replace(
				/(?=<script[^>]*www\.googletagmanager\.com|<title>)/,
				"<script data-swup-ignore-script>document.documentElement.dataset.initialUrl = location.href;</script>",
			);
			await route.fulfill({ response, body });
		},
	);
	for (const query of [
		"giscus=fixture",
		"code=example",
		"state=fixture&code=example",
		"error=denied&state=fixture&error_description=example",
	]) {
		await page.goto(`${articlePath}?from=link&${query}#comments`);
		await expect(page).toHaveURL(`${articlePath}?from=link#comments`);
		await expect(page.locator("html")).toHaveAttribute(
			"data-initial-url",
			page.url(),
		);
		await expect(page.locator("giscus-comments, #comments iframe")).toHaveCount(
			0,
		);
		expect(
			await page.evaluate(() => localStorage.getItem("giscus-session")),
		).toBeNull();
	}
	expect(outgoing).toEqual([]);
});

test("Swup removes legacy callback values before the page view while keeping other parameters", async ({
	page,
}) => {
	if (!firstPost?.ja) return test.skip(true, "No published article.");
	await page.goto("/archive/");
	await expect(page.locator("html")).toHaveClass(/swup-enabled/);
	const link = page.locator(`main a[href^="${articlePath}"]`).first();
	await link.evaluate((anchor) => {
		document.addEventListener(
			"astro:page-load",
			() => {
				document.documentElement.dataset.pageView = location.search;
			},
			{ once: true },
		);
		anchor.setAttribute(
			"href",
			`${anchor.getAttribute("href")}?from=archive&code=example&state=fixture`,
		);
	});
	await link.click();
	await expect(page.locator("#post-container")).toBeVisible();
	await expect(page.locator("html")).toHaveAttribute(
		"data-page-view",
		"?from=archive",
	);
	await expect(page).toHaveURL(`${articlePath}?from=archive`);
});

test.describe("static discussion links", () => {
	test.use({ javaScriptEnabled: false });
	for (const [entries, url] of [
		[posts, postUrl],
		[bits, bitUrl],
	] as const) {
		const thread = entries.find((item) => item.ja?.discussionNumber);
		if (!thread) continue;
		test(`Discussion links are readable without JavaScript: ${url(thread.slug, "ja").pathname}`, async ({
			page,
		}) => {
			for (const locale of locales) {
				const mobile = locale === "en";
				await page.setViewportSize({ width: mobile ? 320 : 1280, height: 720 });
				await page.goto(`${url(thread.slug, locale).pathname}#comments`);
				const link = page.locator("#comments a");
				await expect(link).toHaveAttribute(
					"href",
					`https://github.com/necofuryai/blog-comments/discussions/${thread.ja?.discussionNumber}`,
				);
				await expect(link).toHaveAttribute("target", "_blank");
				await expect(link).toHaveAttribute("rel", "noopener noreferrer");
				await expect(link).toHaveAccessibleName(
					mobile ? "Comment on GitHub" : "GitHub でコメントする",
				);
				expect(
					await link.evaluate((el) => {
						const rect = el.getBoundingClientRect();
						return (
							rect.left >= 0 &&
							rect.right <= innerWidth &&
							rect.height >= 44 &&
							el.scrollWidth <= el.clientWidth
						);
					}),
				).toBe(true);
			}
		});
	}
});

if (firstPost?.ja?.discussionNumber) {
	test("the mobile Discussion action uses the article theme in dark mode after Swup", async ({
		page,
	}) => {
		await page.setViewportSize({ width: 320, height: 720 });
		await page.emulateMedia({ colorScheme: "dark" });
		await page.goto("/archive/");
		await expect(page.locator("html")).toHaveClass(/swup-enabled/);
		await page.locator(`main a[href="${articlePath}"]`).first().click();
		await expect(page.locator("html")).toHaveClass(/\bdark\b/);
		const link = page.locator("#comments a");
		await expect(link).toBeVisible();
		await expect(link).toHaveAttribute("rel", "noopener noreferrer");
		const metrics = await link.evaluate((el) => {
			const share = document.querySelector(
				".post-actions button[data-share-title]",
			);
			if (!share) throw new Error("Missing article share control");
			const style = getComputedStyle(el);
			const reference = getComputedStyle(share);
			return {
				matchesButton:
					style.backgroundColor === reference.backgroundColor &&
					style.color === reference.color,
				fits:
					el.scrollWidth <= el.clientWidth &&
					el.getBoundingClientRect().right <= innerWidth,
				tallEnough: el.getBoundingClientRect().height >= 44,
			};
		});
		expect(metrics).toEqual({
			matchesButton: true,
			fits: true,
			tallEnough: true,
		});
		await page.goBack();
		await expect(page).toHaveURL("/archive/");
		await expect(page.locator("#comments")).toHaveCount(0);
	});

	test("focus mode hides the Discussion link until reading ends", async ({
		page,
	}) => {
		await page.goto(articlePath);
		await expect(page.locator("#comments")).toBeVisible();
		await page.getByRole("button", { name: "集中読書モード" }).click();
		await expect(page.locator("#comments")).toBeHidden();
		await page.getByRole("button", { name: "通常表示に戻る" }).click();
		await expect(page.locator("#comments")).toBeVisible();
	});
}
