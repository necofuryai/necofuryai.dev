import { pluginCollapsibleSections } from "@expressive-code/plugin-collapsible-sections";
import { pluginLineNumbers } from "@expressive-code/plugin-line-numbers";
import { expect, test } from "@playwright/test";
import { ExpressiveCode } from "astro-expressive-code";
import { toHtml } from "astro-expressive-code/hast";
import { pluginCustomCopyButton } from "../../src/plugins/expressive-code/custom-copy-button";
import { pluginLanguageBadge } from "../../src/plugins/expressive-code/language-badge";
import { articlePath } from "./routes";

// The Markdown unit test checks the static wrapper. Use real Expressive Code
// frames and the site's copy button without publishing a test article.
const labels = ["pnpm", "npm", "AWS CLI", "AWS SDK for JavaScript"];
const examples = [
	"pnpm install",
	"npm install",
	"aws --version",
	'const region = "ap-northeast-1";',
];
const standalone =
	'function demo() {\n  const value = "例";\n\n  return value;\n}';
let fragment: string;
test.beforeAll(async () => {
	const ec = new ExpressiveCode({
		plugins: [
			pluginCollapsibleSections(),
			pluginLineNumbers(),
			pluginLanguageBadge(),
			pluginCustomCopyButton(),
		],
		frames: { showCopyToClipboardButton: false },
		defaultProps: { wrap: true, showLineNumbers: false },
	});
	const panels = [];
	for (const [i, code] of examples.entries()) {
		const language = i === 3 ? "typescript" : "sh";
		const { renderedGroupAst } = await ec.render({ code, language });
		panels.push(
			`<div><strong>${labels[i]}</strong>${toHtml(renderedGroupAst)}</div>`,
		);
	}
	const group = `<code-tabs>${panels.join("")}</code-tabs>`;
	const frames = [];
	for (const meta of [
		"showLineNumbers collapse={2-4}",
		'title="a-long-path/to/an-example-configuration-file.ts"',
	]) {
		const { renderedGroupAst } = await ec.render({
			code: standalone,
			language: "typescript",
			meta,
		});
		frames.push(toHtml(renderedGroupAst));
	}
	fragment = `<style>${await ec.getBaseStyles()}${await ec.getThemeStyles()}</style><div data-test-groups>${group.repeat(2)}</div><div data-test-standalone>${frames.join("")}</div>`;
});

test.beforeEach(async ({ page }) => {
	await page.route("**/*", async (route) => {
		const url = new URL(route.request().url());
		if (url.hostname !== "127.0.0.1" && url.hostname !== "localhost")
			return route.abort();
		const path = decodeURI(url.pathname);
		if (path !== articlePath && path !== `/en${articlePath}`)
			return route.continue();
		const response = await route.fetch();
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

const groups = "[data-test-groups] code-tabs";
const blocks = "[data-test-standalone] .frame";

test("code copying waits for the clipboard and includes collapsed lines without gutters or summaries", async ({
	page,
}) => {
	await page.clock.install();
	await page.goto(articlePath);
	const pending = await page.evaluateHandle(() => {
		const write = Promise.withResolvers<void>();
		const copies: string[] = [];
		Object.defineProperty(navigator, "clipboard", {
			value: {
				writeText: async (text: string) => {
					copies.push(text);
					if (copies.length > 1)
						throw new DOMException("Denied", "NotAllowedError");
					await write.promise;
				},
			},
		});
		return { copies, finish: write.resolve };
	});
	const block = page.locator(blocks).first();
	await expect(block.locator("details:not([open]) summary")).toBeVisible();
	await expect(block.locator(".ln").first()).toHaveText("1");
	const button = block.getByRole("button", { name: "コードをコピー" });
	const status = block.getByRole("status");
	await button.press("Enter");
	await expect(button).toBeFocused();
	await expect(button).toHaveCSS("outline-style", "solid");
	await expect(button).toHaveAttribute("aria-busy", "true");
	await button.press("Enter");
	await expect(button).not.toHaveClass(/\bsuccess\b/);
	await expect(status).toBeEmpty();
	expect(await pending.evaluate(({ copies }) => copies)).toEqual([standalone]);
	await pending.evaluate(({ finish }) => finish());
	await expect(button).toHaveClass(/\bsuccess\b/);
	await expect(status).toHaveText("コピーしました");
	// Sorting a list of Bits reconnects the frame while feedback is visible.
	await block.evaluate((frame) => frame.parentElement?.append(frame));
	await page.clock.fastForward(2000);
	await expect(button).not.toHaveClass(/\bsuccess\b/);
	await expect(status).toBeEmpty();
	await button.press("Enter");
	await expect(status).toHaveText("コピーできませんでした");
	await expect(button).not.toHaveClass(/\bsuccess\b/);
	await expect(button).not.toHaveAttribute("aria-busy");
	await expect(page.locator(blocks).last().getByRole("status")).toBeEmpty();
});

test.describe("touch copy", () => {
	test.use({
		hasTouch: true,
		viewport: { width: 320, height: 640 },
		colorScheme: "dark",
	});
	test("standalone and tabbed examples have accessible copy controls without hover or clipboard access", async ({
		page,
	}) => {
		await page.addInitScript(() =>
			Object.defineProperty(navigator, "clipboard", { value: undefined }),
		);
		await page.goto(`/en${articlePath}`);
		for (const block of [
			page.locator(blocks).first(),
			page.locator(blocks).last(),
			page.locator(groups).first(),
		]) {
			const copy = block.getByRole("button", { name: "Copy code" });
			await expect(copy).toHaveCSS("opacity", "1");
			await copy.tap();
			await expect(block.getByRole("status")).toHaveText("Copy failed");
			await expect(copy).not.toHaveClass(/\bsuccess\b/);
			const geometry = await copy.evaluate((button) => {
				const rect = button.getBoundingClientRect();
				const frame = button.closest(".frame");
				const line = frame?.querySelector(".code")?.getBoundingClientRect();
				const title = frame?.querySelector(".title")?.getBoundingClientRect();
				return {
					width: rect.width,
					height: rect.height,
					aboveCode: !!line && rect.bottom <= line.top,
					clearOfTitle: !title || rect.left >= title.right,
					fits: rect.right <= innerWidth,
				};
			});
			expect(geometry).toEqual({
				width: 44,
				height: 44,
				aboveCode: true,
				clearOfTitle: true,
				fits: true,
			});
		}
	});
});

test("code tabs have independent selections, keyboard navigation and matching ARIA references", async ({
	page,
}) => {
	await page.goto(articlePath);
	const first = page.locator(groups).first();
	const second = page.locator(groups).last();
	await expect(first.getByRole("tablist", { name: "コード例" })).toBeVisible();
	const selected = first.getByRole("tab", { selected: true });
	await expect(selected).toHaveText("pnpm");
	await expect(
		first.getByRole("tab", { name: "npm", exact: true }),
	).toHaveAttribute("tabindex", "-1");
	await expect(first.locator(".header:visible")).toHaveCount(0);

	for (const [key, index] of [
		["ArrowRight", 1],
		["End", 3],
		["ArrowRight", 0],
		["ArrowLeft", 3],
		["Home", 0],
	] as const) {
		await selected.press(key);
		await expect(selected).toBeFocused();
		await expect(selected).toHaveText(labels[index]);
		await expect(selected).toHaveAttribute("tabindex", "0");
		const panel = first.getByRole("tabpanel");
		await expect(panel).toHaveAccessibleName(labels[index]);
		await expect(panel.locator("code")).toHaveText(examples[index]);
		await expect(panel).toHaveId(
			(await selected.getAttribute("aria-controls")) ?? "",
		);
	}
	await selected.press("Tab");
	await expect(first.getByRole("tabpanel")).toBeFocused();
	await first.getByRole("tab", { name: "AWS CLI" }).click();
	await expect(selected).toHaveText("AWS CLI");
	await expect(second.getByRole("tab", { selected: true })).toHaveText("pnpm");
	const ids = await page
		.locator(`${groups} [id]`)
		.evaluateAll((nodes) => nodes.map((node) => node.id));
	expect(new Set(ids).size).toBe(ids.length);
});

test("long code tabs scroll inside a narrow dark English article and leave the copy button reachable", async ({
	page,
}) => {
	await page.setViewportSize({ width: 320, height: 640 });
	await page.emulateMedia({ colorScheme: "dark" });
	await page.goto(`/en${articlePath}`);
	const group = page.locator(groups).first();
	const list = group.getByRole("tablist", { name: "Code examples" });
	await expect(list).toBeVisible();
	await list.getByRole("tab").first().press("End");
	const last = list.getByRole("tab").last();
	await expect(last).toBeFocused();
	await expect(last).toHaveAttribute("aria-selected", "true");
	const visible = await last.evaluate((tab) => {
		const row = tab.closest("[role=tablist]");
		if (!row) return false;
		const bounds = row.getBoundingClientRect();
		const rect = tab.getBoundingClientRect();
		return (
			row.scrollLeft > 0 &&
			rect.left >= bounds.left - 1 &&
			rect.right <= bounds.right + 1 &&
			document.documentElement.scrollWidth <= innerWidth
		);
	});
	expect(visible).toBe(true);
	const badgeClearance = await group
		.getByRole("tabpanel")
		.locator("pre[data-language=typescript]")
		.evaluate((pre) => {
			const badge = getComputedStyle(pre, "::before");
			const bottom =
				Number.parseFloat(badge.top) + Number.parseFloat(badge.height);
			const line = pre.querySelector(".code")?.getBoundingClientRect();
			return (line?.top ?? 0) - pre.getBoundingClientRect().top - bottom;
		});
	expect(badgeClearance).toBeGreaterThanOrEqual(0);
	const copy = group.getByRole("button", { name: "Copy code" });
	await expect(copy).toHaveCSS("opacity", "1");
	await copy.click({ trial: true });
});

test("a Swup revisit restores one tab list and copies only the active code once", async ({
	page,
}) => {
	await page.goto("/archive/");
	await expect(page.locator("html")).toHaveClass(/swup-enabled/);
	await page.evaluate(() => {
		const copies: string[] = [];
		document.documentElement.dataset.copies = "[]";
		Object.defineProperty(navigator.clipboard, "writeText", {
			configurable: true,
			value: async (text: string) => {
				copies.push(text);
				document.documentElement.dataset.copies = JSON.stringify(copies);
			},
		});
	});
	const article = page.locator(`main a[href="${articlePath}"]`).first();
	for (let i = 0; i < 2; i++) {
		await article.click();
		const group = page.locator(groups).first();
		await expect(group.getByRole("tablist")).toHaveCount(1);
		await expect(group.getByRole("tab", { selected: true })).toHaveText("pnpm");
		await group.getByRole("tab", { name: "npm", exact: true }).click();
		await group.getByRole("button", { name: "コードをコピー" }).click();
		await expect(page.locator("html")).toHaveAttribute(
			"data-copies",
			JSON.stringify(Array(i + 1).fill("npm install")),
		);
		await page.goBack();
		await expect(article).toBeVisible();
	}
});

test("print shows all labeled examples and returning to screen keeps the selected tab", async ({
	page,
}) => {
	await page.goto(articlePath);
	const group = page.locator(groups).first();
	await group.getByRole("tab", { name: "AWS CLI" }).click();
	await page.emulateMedia({ media: "print" });
	await expect(group.locator("strong:visible")).toHaveText(labels);
	await expect(group.locator("code:visible")).toHaveText(examples);
	await expect(group.locator("button:visible")).toHaveCount(0);
	await expect(page.locator(`${blocks} .copy-btn:visible`)).toHaveCount(0);
	await page.emulateMedia({ media: "screen" });
	await expect(group.getByRole("tabpanel")).toHaveAccessibleName("AWS CLI");
	await expect(group.locator("strong:visible")).toHaveCount(0);
});

test.describe("without JavaScript", () => {
	test.use({ javaScriptEnabled: false });
	test("all code examples retain their labels and source order", async ({
		page,
	}) => {
		await page.goto(articlePath);
		const group = page.locator(groups).first();
		await expect(group.getByRole("tablist")).toHaveCount(0);
		await expect(group.locator(".copy-btn:visible")).toHaveCount(0);
		await expect(page.locator(`${blocks} .copy-btn:visible`)).toHaveCount(0);
		await expect(page.locator(`${blocks} code:visible`)).toHaveCount(2);
		await expect(group.locator("strong:visible")).toHaveText(labels);
		await expect(group.locator("code:visible")).toHaveText(examples);
	});
});
