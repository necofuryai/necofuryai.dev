import { expect, type Page, test } from "@playwright/test";
import { expressiveCodeConfig } from "../../src/config";

test.beforeEach(async ({ page }) => {
	await page.route("**/*", (route) => {
		const url = new URL(route.request().url());
		return url.hostname === "127.0.0.1" || url.hostname === "localhost"
			? route.continue()
			: route.abort();
	});
});

test.afterEach(async ({ page }) => {
	expect(await page.pageErrors()).toEqual([]);
});

async function expectHue(page: Page, hue?: string) {
	const value =
		hue ?? (await page.locator("#config-carrier").getAttribute("data-hue"));
	if (!value) throw new Error("Missing default hue");
	await expect(page.locator("#colorSlider")).toHaveValue(value);
	await expect(page.locator("#hueValue")).toHaveText(value);
	await expect(page.locator("html")).toHaveCSS("--hue", value);
}

test("the system theme and display controls work when localStorage itself is blocked", async ({
	page,
}) => {
	await page.emulateMedia({ colorScheme: "dark" });
	await page.addInitScript(() => {
		Object.defineProperty(window, "localStorage", {
			get() {
				throw new DOMException("Storage denied", "SecurityError");
			},
		});
	});
	await page.goto("/");
	const root = page.locator("html");
	await expect(root).toHaveClass(/\bdark\b/);
	await expect(root).toHaveAttribute("data-theme", expressiveCodeConfig.theme);
	await expect(root).toHaveCSS("--banner-height-extend", /^\d+px$/);
	await expect(
		page.locator("#light-dark-panel").getByText("システム"),
	).toHaveAttribute("aria-pressed", "true");
	await page.emulateMedia({ colorScheme: "light" });
	await expect(root).not.toHaveClass(/\bdark\b/);

	await page.locator("#display-settings-switch").click();
	await expectHue(page);
	await page.locator("#colorSlider").fill("0");
	await expectHue(page, "0");
	await page.getByRole("button", { name: "既定の色に戻す" }).click();
	await expectHue(page);
	await page.getByRole("checkbox", { name: "バナーに星を表示" }).uncheck();
	await expect(page.locator("#banner-stars")).toBeHidden();
	await page.locator("#scheme-switch").click();
	await page.emulateMedia({ colorScheme: "dark" });
	await expect(
		page.locator("#light-dark-panel").getByText("ライト"),
	).toHaveAttribute("aria-pressed", "true");
	await expect(root).not.toHaveClass(/\bdark\b/);
});

for (const [width, mode] of [
	[1024, "auto"],
	[320, "dark"],
] as const) {
	test(`navbar controls keep their positions and ${mode} icon through hydration at ${width}px`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 720 });
		await page.emulateMedia({ colorScheme: "dark" });
		if (mode === "dark") {
			await page.addInitScript(() => localStorage.setItem("theme", "dark"));
		}
		const warnings: string[] = [];
		page.on("console", (message) => {
			if (/hydrat/i.test(message.text())) warnings.push(message.text());
		});
		const scripts = Promise.withResolvers<void>();
		await page.route("**/*.js", async (route) => {
			await scripts.promise;
			await route.fallback();
		});
		const root = page.locator("html");
		const theme = page.locator("#scheme-switch");
		const icon = theme.locator("[data-mode]:visible");
		const search = width < 1024 ? "#search-switch" : "#site-search-desktop";
		const positions = () =>
			page
				.locator(`.language-switch, ${search}, #scheme-switch`)
				.evaluateAll((controls) =>
					controls.map((control) => {
						const { left, width } = control.getBoundingClientRect();
						return [left, width];
					}),
				);
		let before: number[][];
		try {
			await page.goto(width < 1024 ? "/en/" : "/", { waitUntil: "commit" });
			await expect(root).toHaveClass(/\bdark\b/);
			await expect(theme).toBeDisabled();
			await expect(icon).toHaveAttribute("data-mode", mode);
			await expect(page.locator(search)).toBeVisible();
			await expect(page.locator(search)).toBeDisabled();
			await page.evaluate(() =>
				document.fonts.load("700 16px Roboto", "JA EN"),
			);
			before = await positions();
			// System mode must catch a preference change before hydration.
			await page.emulateMedia({ colorScheme: "light" });
		} finally {
			scripts.resolve();
		}
		await expect(theme).toBeEnabled();
		await expect(page.locator(search)).toBeEnabled();
		const english = width < 1024;
		await expect(page.locator("#site-search-desktop")).toHaveAttribute(
			"placeholder",
			english ? "Search" : "検索",
		);
		await expect(page.locator("#colorSlider")).toHaveAttribute(
			"aria-label",
			english ? "Theme Color" : "テーマカラー",
		);
		await expect(page.locator("#light-dark-panel button")).toHaveText(
			english ? ["Light", "Dark", "System"] : ["ライト", "ダーク", "システム"],
		);
		await expect(icon).toHaveAttribute("data-mode", mode);
		expect(await positions()).toEqual(before);
		if (mode === "auto") await expect(root).not.toHaveClass(/\bdark\b/);
		else await expect(root).toHaveClass(/\bdark\b/);
		expect(await page.evaluate(() => localStorage.getItem("theme"))).toBe(
			mode === "auto" ? null : mode,
		);
		expect(warnings).toEqual([]);
	});
}

test("failed writes and removals keep the current settings through Swup visits", async ({
	page,
}) => {
	await page.addInitScript(() => {
		localStorage.setItem("theme", "light");
		localStorage.setItem("hue", "0");
		localStorage.setItem("hideBannerStars", "true");
		Storage.prototype.setItem = () => {
			throw new DOMException("Full", "QuotaExceededError");
		};
		Storage.prototype.removeItem = () => {
			throw new DOMException("Read only", "SecurityError");
		};
	});
	await page.goto("/en/");
	const root = page.locator("html");
	await expect(root).toHaveClass(/\bswup-enabled\b/);
	await expectHue(page, "0");
	await expect(root).toHaveAttribute("data-hide-stars", "");
	await page.locator("#scheme-switch").click();
	await expect(root).toHaveClass(/\bdark\b/);
	await page.locator("#display-settings-switch").click();
	await page.locator("#colorSlider").fill("360");
	await expectHue(page, "360");
	const stars = page.getByRole("checkbox", {
		name: "Show stars on the banner",
	});
	await stars.check();
	await expect(page.locator("#banner-stars")).toBeVisible();
	await page.evaluate(() =>
		document.addEventListener(
			"swup:visit:end",
			() => {
				document.documentElement.dataset.visitEnded = "true";
			},
			{ once: true },
		),
	);
	await page.locator('#navbar a[href="/en/about/"]:visible').first().click();
	await expect(root).toHaveAttribute("data-visit-ended", "true");
	await expect(root).toHaveClass(/\bdark\b/);
	await expectHue(page, "360");
	await expect(root).not.toHaveAttribute("data-hide-stars", "");
	await page.locator("#display-settings-switch").click();
	await expect(stars).toBeChecked();
	expect(
		await page.evaluate(() =>
			["theme", "hue", "hideBannerStars"].map((key) =>
				localStorage.getItem(key),
			),
		),
	).toEqual(["light", "0", "true"]);
});

test("one unreadable key does not reset the others or overwrite the saved hue", async ({
	page,
}) => {
	await page.addInitScript(() => {
		localStorage.setItem("theme", "dark");
		localStorage.setItem("hue", "120");
		localStorage.setItem("hideBannerStars", "true");
		const get = Storage.prototype.getItem;
		Storage.prototype.getItem = function (key) {
			if (key === "hue") throw new DOMException("Read denied", "SecurityError");
			return get.call(this, key);
		};
	});
	await page.goto("/");
	await expectHue(page);
	await expect(page.locator("html")).toHaveClass(/\bdark\b/);
	await expect(page.locator("#banner-stars")).toBeHidden();
	expect(await page.evaluate(() => localStorage.hue)).toBe("120");
});

test("invalid preferences fall back without saving over them on load", async ({
	page,
}) => {
	await page.emulateMedia({ colorScheme: "dark" });
	await page.addInitScript(() => {
		localStorage.setItem("theme", "sepia");
		localStorage.setItem("hue", "120px");
		localStorage.setItem("hideBannerStars", "false");
	});
	await page.goto("/en/");
	await expectHue(page);
	await expect(page.locator("html")).toHaveClass(/\bdark\b/);
	await expect(
		page.locator("#light-dark-panel").getByText("System"),
	).toHaveAttribute("aria-pressed", "true");
	await expect(page.locator("#banner-stars")).toBeVisible();
	expect(await page.evaluate(() => localStorage.getItem("hue"))).toBe("120px");
});

test("only user edits persist, including when the saved hue falls between slider steps", async ({
	page,
}) => {
	await page.setViewportSize({ width: 375, height: 812 });
	await page.goto("/");
	await expectHue(page);
	expect(
		await page.evaluate(() => [
			localStorage.getItem("theme"),
			localStorage.getItem("hue"),
		]),
	).toEqual([null, null]);

	await page.evaluate(() => localStorage.setItem("hue", "123"));
	await page.reload();
	await expectHue(page, "125");
	expect(await page.evaluate(() => localStorage.getItem("hue"))).toBe("123");
	await page.locator("#display-settings-switch").click();
	await page.locator("#colorSlider").fill("360");
	await page.goto("/en/");
	await expectHue(page, "360");
	await page.locator("#display-settings-switch").click();
	await page.getByRole("button", { name: "Reset to Default" }).click();
	await page.reload();
	await expectHue(page);
});
