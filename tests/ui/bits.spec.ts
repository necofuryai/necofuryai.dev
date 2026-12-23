import { expect, type Page, test } from "@playwright/test";
import { PAGE_SIZE } from "../../src/constants/constants";
import { bits, bitUrl } from "./routes";

test.beforeEach(async ({ page }) => {
	await page.route("**/*", async (route) => {
		const url = new URL(route.request().url());
		if (url.hostname !== "127.0.0.1" && url.hostname !== "localhost")
			return route.abort();
		return route.continue();
	});
});

test("the content links switch between posts and Bits without replacing the document", async ({
	page,
}) => {
	await page.goto("/");
	await expect(page.locator("html")).toHaveClass(/\bswup-enabled\b/);
	await page.evaluate(() =>
		document.documentElement.setAttribute("data-bits-test", ""),
	);
	const tabs = page.locator("main .content-tabs");
	await expect(tabs.locator("[aria-current]")).toHaveText("記事");
	await tabs.getByRole("link", { name: "Bits" }).click();
	await expect(page).toHaveURL("/bits/");
	await expect(tabs.locator("[aria-current]")).toHaveText("Bits");
	await expect(page.locator("main h1").first()).toHaveText(
		"あたらしいインターネッツ",
	);
	if (!bits.some((bit) => bit.ja)) {
		await expect(page.locator("[data-empty-bits]")).toContainText(
			"公開中の投稿はまだありません",
		);
		await expect(page.locator("main select")).toHaveCount(0);
	}
	await tabs.getByRole("link", { name: "記事" }).click();
	await expect(page).toHaveURL("/");
	await expect(tabs.locator("[aria-current]")).toHaveText("記事");
	await expect(page.locator("html")).toHaveAttribute("data-bits-test", "");
});

// Exercise the production island before the first Bit is published. Only the
// static Markdown slot is replaced. The actual manuscripts, links and fallback
// metadata are checked independently in discovery.spec.ts.
async function sampleList(page: Page) {
	const cards = Array.from({ length: PAGE_SIZE + 1 }, (_, index) => {
		const tags =
			[["Go", "AWS"], ["AWS"], ["C++", "Go"], ["日本語 & #1"]][index] ?? [];
		const date = new Date(Date.UTC(2026, 11, 20 - index)).toISOString();
		return `<article class="card-base" data-bit="b${index}" data-tags='${JSON.stringify(tags)}'>
			<time datetime="${date}">${date.slice(0, 10)}</time>
			<div class="bit-body"><div data-bit-part="1">First ${index} <a href="#note-${index}">脚注</a></div>
			<div data-bit-part="2">Next ${index}</div>
			<section data-footnotes id="note-${index}">Note ${index}</section>
			<details data-thread hidden><summary>続きを表示</summary></details></div>
		</article>`;
	}).join("");
	await page.route(/\/bits\/(?:\?[^/]*)?$/, async (route) => {
		const response = await route.fetch();
		const html = await response.text();
		const body = html.replace(
			/(class="bit-list [^"]*"[^>]*>[\s\S]*?<astro-slot>)[\s\S]*?(<\/astro-slot>)/,
			(_, start, end) => start + cards + end,
		);
		await route.fulfill({ response, body });
	});
}

test("tag combinations, date order and locale links follow the Bits URL across visits", async ({
	page,
}) => {
	await sampleList(page);
	await page.goto("/bits/");
	await expect(page.locator("html")).toHaveClass(/\bswup-enabled\b/);
	const visible = page.locator("article[data-bit]:visible");
	const tag = (name: string) => page.getByRole("button", { name, exact: true });
	await expect(tag("Go")).toBeVisible();
	await expect(visible).toHaveCount(PAGE_SIZE);
	await tag("Go").press("Enter");
	await tag("AWS").click();
	await expect(tag("AWS")).toHaveAttribute("aria-pressed", "true");
	await expect(visible).toHaveCount(3);
	await page.getByLabel("投稿の並び順").selectOption("oldest");
	await expect(visible.first()).toHaveAttribute("data-bit", "b2");
	await page.getByLabel("タグの一致条件").selectOption("all");
	await expect(visible).toHaveCount(1);
	await expect(visible).toHaveAttribute("data-bit", "b0");
	await page.getByLabel("タグの並び順").selectOption("count");
	await expect(tag("Go")).toHaveAccessibleDescription("2件");
	await expect(page.locator("fieldset button span:first-child")).toHaveText([
		"AWS",
		"Go",
		"C++",
		"日本語 & #1",
	]);
	const url = "/bits/?tag=Go&tag=AWS&match=all&sort=oldest&tagSort=count";
	await expect(page).toHaveURL(url);
	const english = page.locator('.language-switch a[hreflang="en"]');
	await expect(english).toHaveAttribute("href", `/en${url}`);
	await page.locator('.content-tabs a[href="/"]').click();
	await expect(page).toHaveURL("/");
	await page.goBack();
	await expect(page).toHaveURL(url);
	await expect(visible).toHaveCount(1);
	await expect(page.getByLabel("タグの一致条件")).toHaveValue("all");
	await english.click();
	await expect(page).toHaveURL(`/en${url}`);
	await expect(page.getByLabel("Sort bits")).toHaveValue("oldest");
	await expect(page.getByLabel("Sort tags")).toHaveValue("count");
	await expect(visible).toHaveCount(1);
	await tag("C++").click();
	await expect(page.getByText("No bits match these filters.")).toBeVisible();
	await tag("Clear filters").click();
	await expect(visible).toHaveCount(PAGE_SIZE);
	await expect(visible.first()).toHaveAttribute("data-bit", `b${PAGE_SIZE}`);
});

test("Bits paginate after filtering and preserve accessible thread controls on mobile", async ({
	page,
}) => {
	await sampleList(page);
	await page.setViewportSize({ width: 320, height: 740 });
	await page.emulateMedia({ colorScheme: "dark" });
	await page.goto("/bits/?sort=oldest");
	const visible = page.locator("article[data-bit]:visible");
	await expect(visible).toHaveCount(PAGE_SIZE);
	await page.getByRole("link", { name: "次のページ" }).click();
	await expect(page).toHaveURL("/bits/?sort=oldest&page=2");
	await expect(visible).toHaveCount(1);
	await expect(visible).toHaveAttribute("data-bit", "b0");
	const part = visible.locator('[data-bit-part="2"]');
	await expect(part).toBeHidden();
	await visible.locator("summary").press("Enter");
	await expect(part).toBeVisible();
	await visible.locator("summary").press("Space");
	await expect(part).toBeHidden();
	const note = visible.locator("[data-footnotes]");
	await expect(note).toBeHidden();
	await visible.getByRole("link", { name: "脚注" }).click();
	await expect(note).toBeVisible();
	await expect(part).toBeVisible();
	await expect(visible.locator("details > :last-child")).toHaveText("Note 0");
	await page.getByRole("button", { name: "日本語 & #1", exact: true }).click();
	await expect(page).toHaveURL(
		"/bits/?tag=%E6%97%A5%E6%9C%AC%E8%AA%9E+%26+%231&sort=oldest",
	);
	await expect(visible).toHaveAttribute("data-bit", "b3");
	await expect(page.locator("html")).toHaveClass(/\bdark\b/);
	expect(
		await page
			.locator("main")
			.evaluate((el) => el.scrollWidth <= el.clientWidth),
	).toBe(true);
});

const first = bits
	.filter((item) => item.ja)
	.sort(
		(a, b) =>
			(b.ja?.published.getTime() ?? 0) - (a.ja?.published.getTime() ?? 0),
	)[0];
if (first) {
	test.describe("static Bits pages", () => {
		test.use({ javaScriptEnabled: false });
		test("the entire thread remains readable without JavaScript", async ({
			page,
		}) => {
			await page.goto("/en/");
			await page
				.locator(".content-tabs")
				.getByRole("link", { name: "Bits" })
				.click();
			await expect(page).toHaveURL("/en/bits/");
			const card = page.locator(`article[data-bit="${first.slug}"]`);
			const count = await card.locator("[data-bit-part]").count();
			expect(count).toBeGreaterThan(0);
			await expect(card.locator("[data-bit-part]:visible")).toHaveCount(count);
			await expect(card.locator("details[data-thread]")).not.toBeVisible();
			await card.locator("header h2 a").click();
			await expect(page).toHaveURL(bitUrl(first.slug, "en").pathname);
			await expect(card.locator("[data-bit-part]:visible")).toHaveCount(count);
		});
	});

	test("published Bits link to full threads and back to the list", async ({
		page,
	}) => {
		await page.goto("/bits/");
		const card = page.locator(`article[data-bit="${first.slug}"]`);
		await expect(page.getByLabel("投稿の並び順")).toBeVisible();
		const count = await card.locator("[data-bit-part]").count();
		if (count > 1) {
			await expect(card.locator("[data-bit-part]:visible")).toHaveCount(1);
			await card.locator("details[data-thread] > summary").click();
			await expect(card.locator("[data-bit-part]:visible")).toHaveCount(count);
		} else {
			await expect(card.locator("details[data-thread]")).toHaveCount(0);
		}
		await card.locator("header h2 a").click();
		await expect(page).toHaveURL(bitUrl(first.slug, "ja").pathname);
		await expect(card.locator("h1").first()).toHaveText(
			first.ja?.title.trim() ?? "",
		);
		await expect(card.locator("[data-bit-part]:visible")).toHaveCount(count);
		await page.getByRole("link", { name: "一覧に戻る" }).click();
		await expect(page).toHaveURL("/bits/");
		await expect(card).toBeVisible();
	});
}
