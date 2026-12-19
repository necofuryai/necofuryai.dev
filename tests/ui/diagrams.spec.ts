import { expect, type Locator, test } from "@playwright/test";
import { firstPost, articlePath as markdownPath } from "./routes";

// Exercise the real production bundle and Swup navigation without publishing
// a demo article. The unit test checks the Markdown that produces these hosts.
test.beforeEach(async ({ page }) => {
	await page.route("**/*", async (route) => {
		const url = new URL(route.request().url());
		if (url.hostname !== "127.0.0.1" && url.hostname !== "localhost")
			return route.abort();
		const path = decodeURI(url.pathname);
		if (path !== markdownPath && path !== `/en${markdownPath}`)
			return route.continue();
		const response = await route.fetch();
		const fragment =
			'<article-diagram class="not-prose" data-diagram="pipeline-timeline"><p>Static explanation</p></article-diagram>';
		const body = (await response.text()).replace(
			/<div [^>]*class="[^"]*\bcustom-md\b[^"]*"[^>]*>/,
			(match) => match + fragment.repeat(2),
		);
		await route.fulfill({ response, body });
	});
});

test.afterEach(async ({ page }) => {
	// A background fetch can outlive the last assertion. Finish reading the
	// page before Playwright closes the context and disposes the response.
	await page.unrouteAll({ behavior: "wait" });
});

async function bars(figure: Locator) {
	return figure.locator("rect[data-job]").evaluateAll((elements) =>
		elements.map((element) => {
			const { left, right, width } = element.getBoundingClientRect();
			return { left, right, width };
		}),
	);
}

async function expectModeIndicator(figure: Locator) {
	const selected = figure.locator('input[type="radio"]:checked + span');
	const other = figure.locator('input[type="radio"]:not(:checked) + span');
	// Keep the selection visible without color, even when focus moves away.
	await expect(selected).toHaveCSS("text-decoration-line", "underline");
	await expect(other).toHaveCSS("text-decoration-line", "none");
	const accent = await figure
		.page()
		.locator(".language-switch a[aria-current] span")
		.evaluate((el) => getComputedStyle(el).backgroundColor);
	await expect(selected).toHaveCSS("background-color", accent);
}

test("the two timelines have independent, keyboard-operable controls and a common time scale", async ({
	page,
}) => {
	await page.goto(markdownPath);
	const diagrams = page.getByRole("figure", {
		name: "GitHub Actions の実行時間",
	});
	const first = diagrams.first();
	const second = diagrams.nth(1);
	await expect(first).toBeVisible();
	await page.locator("article-diagram").nth(1).scrollIntoViewIfNeeded();
	await expect(second).toBeVisible();
	const status = first.getByRole("status");
	await expect(status).toContainText("所要時間 6分");
	await expectModeIndicator(first);
	const [build, check, lint] = await bars(first);
	expect(build.right).toBeCloseTo(check.left, 0);
	expect(check.right).toBeCloseTo(lint.left, 0);
	await first.getByRole("radio", { name: "直列実行" }).press("ArrowRight");
	await expect(first.getByRole("radio", { name: "並列実行" })).toBeChecked();
	await expect(status).toContainText("所要時間 5分");
	await expect(
		first.getByText("直列より1分短縮", { exact: true }),
	).toBeVisible();
	const parallel = await bars(first);
	expect(parallel[2].left).toBeCloseTo(build.left, 0);
	expect(parallel[2].width).toBeCloseTo(lint.width, 0);
	await expect(first.locator("rect[data-job=Lint]")).toHaveCSS(
		"transition-duration",
		"0s",
	);
	const slider = first.getByRole("slider", { name: "Lint" });
	await slider.press("End");
	await expectModeIndicator(first);
	await expect(slider).toHaveAttribute("aria-valuetext", "10分");
	await expect(status).toContainText("所要時間 10分");
	await expect(second.getByRole("radio", { name: "直列実行" })).toBeChecked();
	await expect(second.getByRole("status")).toContainText("所要時間 6分");
	const reset = first.getByRole("button", { name: "リセット" });
	await reset.press("Enter");
	await expect(reset).toBeFocused();
	await expect(reset).toBeDisabled();
	await expect(slider).toHaveValue("1");
	await expect(first.getByRole("radio", { name: "直列実行" })).toBeChecked();
	await expectModeIndicator(first);
	await expect(status).toContainText("所要時間 6分");
});

test("English timeline fits a narrow dark screen even at maximum duration", async ({
	page,
}) => {
	await page.setViewportSize({ width: 320, height: 700 });
	await page.emulateMedia({
		colorScheme: "dark",
		reducedMotion: "no-preference",
	});
	await page.goto(`/en${markdownPath}`);
	const figure = page
		.getByRole("figure", { name: "GitHub Actions run time" })
		.first();
	await expect(figure).toHaveAttribute("lang", "en");
	for (const job of ["Build", "Test", "Lint"]) {
		await figure.getByRole("slider", { name: job }).press("End");
	}
	await expect(figure.getByRole("status")).toContainText("Elapsed 30 min");
	await figure.getByRole("radio", { name: "Parallel" }).check();
	await expectModeIndicator(figure);
	await expect(figure.getByRole("status")).toContainText("Elapsed 20 min");
	await expect(figure.getByText("10 min saved", { exact: true })).toBeVisible();
	await expect(figure.locator("rect[data-job=Lint]")).not.toHaveCSS(
		"transition-duration",
		"0s",
	);
	expect(await figure.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
		true,
	);
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= innerWidth,
		),
	).toBe(true);
});

test("Swup mounts diagrams after navigation and disposes them when leaving", async ({
	page,
}) => {
	const errors: string[] = [];
	page.on("pageerror", (error) => errors.push(error.message));
	await page.goto("/archive/");
	await expect.poll(() => page.evaluate(() => "swup" in window)).toBe(true);
	await page.evaluate(() =>
		document.documentElement.setAttribute("data-same-page", "yes"),
	);
	const article = page.locator(`main a[href="${markdownPath}"]`);
	const host = page.locator("article-diagram").first();
	for (let i = 0; i < 2; i++) {
		await article.click();
		await host.scrollIntoViewIfNeeded();
		await expect(host.getByRole("figure")).toHaveCount(1);
		await expect(host.getByRole("figure")).toHaveCSS(
			"container-type",
			"inline-size",
		);
		await expect(host.locator(".timeline")).toHaveCSS("display", "grid");
		await expect(host.getByRole("radio", { name: "直列実行" })).toBeChecked();
		await host.getByRole("radio", { name: "並列実行" }).check();
		const previous = await host.elementHandle();
		await page.goBack();
		await expect(article).toBeVisible();
		await expect(page.locator("html")).toHaveAttribute("data-same-page", "yes");
		expect(
			await previous.evaluate((el) => el.querySelector("figure") === null),
		).toBe(true);
		await previous.dispose();
	}
	expect(errors).toEqual([]);
});

test("the static explanation is preserved if the diagram module cannot load", async ({
	page,
}) => {
	let requested = false;
	await page.route("**/_astro/PipelineTimeline*.js", (route) => {
		requested = true;
		return route.abort();
	});
	await page.goto(firstPost ? "/about/" : "/privacy/");
	expect(requested).toBe(false);
	await page.goto(markdownPath);
	await expect.poll(() => requested).toBe(true);
	const host = page.locator("article-diagram").first();
	await expect(host).toHaveText("Static explanation");
	await expect(host).toBeVisible();
});
