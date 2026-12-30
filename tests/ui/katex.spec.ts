import { readdirSync } from "node:fs";
import { createMarkdownProcessor } from "@astrojs/markdown-remark";
import { expect, type Page, test } from "@playwright/test";
import rehypeKatex from "rehype-katex";
import remarkMath from "remark-math";
import { rehypeKatexStyles } from "../../src/plugins/rehype-katex-styles.mjs";

// Exercise Swup and the real compiled CSS even when no published entry
// contains math. discovery.spec.ts checks the unmodified page heads.
let fragment: string;
let stylesheet: string;
test.beforeAll(async () => {
	const css = readdirSync("dist/_astro").find((name) =>
		/^katex\.[\w-]+\.css$/.test(name),
	);
	if (!css) throw new Error("Missing standalone KaTeX stylesheet");
	stylesheet = `/_astro/${css}`;
	const processor = await createMarkdownProcessor({
		syntaxHighlight: false,
		remarkPlugins: [remarkMath],
		rehypePlugins: [rehypeKatex, rehypeKatexStyles],
	});
	const sum = Array.from({ length: 24 }, (_, i) => `x_{${i + 1}}`).join(" + ");
	const { code } = await processor.render(`Inline $x^2$\n\n$$\n${sum}\n$$`);
	fragment = `<section data-test-math>${code}</section>`;
});

test.use({ viewport: { width: 375, height: 780 } });
test.beforeEach(async ({ page }) => {
	await page.route("**/*", async (route) => {
		const url = new URL(route.request().url());
		if (url.hostname !== "127.0.0.1" && url.hostname !== "localhost")
			return route.abort();
		if (url.pathname !== "/about/") return route.continue();
		const response = await route.fetch();
		let body = await response.text();
		if (!body.includes(stylesheet)) {
			body = body.replace(
				"</head>",
				`<link rel="stylesheet" href="${stylesheet}" data-katex></head>`,
			);
		}
		body = body.replace(
			/<div [^>]*class="[^"]*\bcustom-md\b[^"]*"[^>]*>/,
			(tag) => tag + fragment,
		);
		await route.fulfill({ response, body });
	});
});

test.afterEach(async ({ page }) => {
	await page.unrouteAll({ behavior: "wait" });
});

async function checkMath(page: Page) {
	const math = page.locator("[data-test-math]");
	await expect(page.locator("head link[data-katex]")).toHaveCount(1);
	await expect(math.locator(".katex").first()).toHaveCSS(
		"font-family",
		/KaTeX_Main/,
	);
	const viewport = math.locator(".katex-viewport");
	await viewport.scrollIntoViewIfNeeded();
	// A CSS family name alone would also match a missing or broken font.
	expect(
		await page.evaluate(
			async () => (await document.fonts.load("16px KaTeX_Main", "2")).length,
		),
	).toBeGreaterThan(0);
	await expect(viewport).toHaveAttribute("tabindex", "0");
	expect(
		await viewport.evaluate(
			(el) => el.getBoundingClientRect().right <= innerWidth,
		),
	).toBe(true);
	await viewport.focus();
	await page.keyboard.down("ArrowRight");
	try {
		await expect
			.poll(() => viewport.evaluate((el) => el.scrollLeft))
			.toBeGreaterThan(0);
	} finally {
		await page.keyboard.up("ArrowRight");
	}
}

test("KaTeX styles follow the article through Swup history", async ({
	page,
}) => {
	const requested: string[] = [];
	page.on("request", (request) => {
		const path = new URL(request.url()).pathname;
		if (path === stylesheet || path.includes("/KaTeX_")) requested.push(path);
	});
	await page.goto("/");
	const root = page.locator("html");
	await expect(root).toHaveClass(/swup-enabled/);
	expect(requested).toEqual([]);
	await page.evaluate(
		() => (document.documentElement.dataset.mathVisit = "initial"),
	);
	await page.locator("#nav-menu-switch").click();
	await page.locator('#nav-menu-panel a[href="/about/"]').click();
	await checkMath(page);
	expect(requested).toContain(stylesheet);
	expect(requested.some((path) => path.endsWith(".woff2"))).toBe(true);
	await page.goBack();
	await expect(page.locator("[data-test-math]")).toHaveCount(0);
	await expect(page.locator("head link[data-katex]")).toHaveCount(0);
	await page.goForward();
	await checkMath(page);
	await expect(root).toHaveAttribute("data-math-visit", "initial");
	await expect(
		page.locator("[data-test-math] [data-overlayscrollbars-viewport]"),
	).toHaveCount(1);
});

test("native overlays defer custom scrollbars until a formula needs them", async ({
	page,
}) => {
	// Make the scrollbars take no space even on CI hosts with classic scrollbars.
	await page.route("/", async (route) => {
		const response = await route.fetch();
		const body = (await response.text()).replace(
			"</head>",
			"<style>* { scrollbar-width: none !important }</style></head>",
		);
		await route.fulfill({ response, body });
	});
	const modulePath = "**/_astro/overlayscrollbars.*.js";
	let requests = 0;
	const release = Promise.withResolvers<void>();
	await page.route(modulePath, async (route) => {
		requests++;
		await release.promise;
		await route.fallback();
	});
	try {
		await page.goto("/");
		await expect(page.locator("html")).toHaveClass(/swup-enabled/);
		await expect(
			page.locator("[data-overlayscrollbars-initialize]"),
		).toHaveCount(0);
		expect(requests).toBe(0);
		await page.locator("#nav-menu-switch").click();
		await page.locator('#nav-menu-panel a[href="/about/"]').click();
		const viewport = page.locator("[data-test-math] .katex-viewport");
		await viewport.scrollIntoViewIfNeeded();
		await expect.poll(() => requests).toBe(1);
		await expect(viewport).toHaveAttribute("tabindex", "0");
		await expect(viewport).toHaveCSS("overflow-x", "auto");
		await page.goBack();
		await expect(viewport).toHaveCount(0);
	} finally {
		release.resolve();
	}
	await page.goForward();
	await page
		.locator("[data-test-math] .katex-viewport")
		.scrollIntoViewIfNeeded();
	await expect(
		page.locator("[data-test-math] [data-overlayscrollbars-viewport]"),
	).toHaveCount(1);
	await checkMath(page);
});

test.describe("static math", () => {
	test.use({ javaScriptEnabled: false, colorScheme: "dark" });
	test("a long equation stays readable without JavaScript", async ({
		page,
	}) => {
		await page.goto("/about/");
		await page.locator("html").evaluate((root) => root.classList.add("dark"));
		await checkMath(page);
	});
});
