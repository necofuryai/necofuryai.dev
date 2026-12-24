import { expect } from "@playwright/test";
import { PAGE_SIZE } from "../../src/constants/constants";
import { reactionItem, sampleList, test } from "./bit-fixture";
import { bits, bitUrl, locales, SITE_ORIGIN } from "./routes";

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

test("a static deployment makes no API requests even for a shared ranking URL", async ({
	page,
}) => {
	await sampleList(page);
	const apiCalls: string[] = [];
	page.on("request", (request) => {
		if (request.url().includes("/api/bits/")) apiCalls.push(request.method());
	});
	await page.goto("/bits/?tag=Go&sort=popular");
	await expect(page.getByLabel("投稿の並び順")).toHaveValue("newest");
	await expect(page).toHaveURL("/bits/?tag=Go");
	await expect(page.locator('option[value="popular"]')).toHaveCount(0);
	await expect(
		page.getByRole("button", { name: /リアクションを追加/ }),
	).toHaveCount(0);
	await expect(page.locator("article[data-bit-id]:visible")).toHaveCount(2);
	await expect(page.getByRole("button", { name: "Share 0" })).toBeVisible();
	expect(apiCalls).toEqual([]);
});

test("sharing a filtered Bit uses its own URL and resets when another card is opened", async ({
	page,
}) => {
	await sampleList(page);
	await page.addInitScript(() => {
		Object.defineProperty(navigator, "share", { value: undefined });
		Object.defineProperty(navigator, "clipboard", {
			value: {
				writeText: async (url: string) => {
					document.documentElement.dataset.copied = url;
				},
			},
		});
	});
	await page.goto("/bits/?tag=Go&sort=oldest");
	const trigger = page.getByRole("button", { name: "Share 2" });
	await trigger.press("Enter");
	const dialog = page.getByRole("dialog", { name: "投稿を共有" });
	const url = `${SITE_ORIGIN}/bits/b2/`;
	await expect(dialog.getByLabel("投稿のURL")).toHaveValue(url);
	await expect(dialog.getByRole("link")).toHaveCount(4);
	await expect(
		dialog.getByRole("button", { name: "ほかのアプリで共有" }),
	).toHaveCount(0);
	const targets = await dialog.getByRole("link").evaluateAll((links) =>
		links.map((link) => {
			const a = link as HTMLAnchorElement;
			const href = new URL(a.href);
			return {
				host: href.hostname,
				url:
					href.searchParams.get("url") ??
					href.searchParams.get("text")?.split("\n").at(-1),
				blank:
					a.target === "_blank" &&
					a.relList.contains("noopener") &&
					a.relList.contains("noreferrer"),
			};
		}),
	);
	expect(targets).toEqual(
		["x.com", "bsky.app", "social-plugins.line.me", "b.hatena.ne.jp"].map(
			(host) => ({ host, url, blank: true }),
		),
	);
	await dialog.getByRole("button", { name: "コピー" }).click();
	await expect(dialog.getByRole("status")).toHaveText("コピーしました");
	await expect(page.locator("html")).toHaveAttribute("data-copied", url);
	await page.keyboard.press("Escape");
	await expect(dialog).toHaveCount(0);
	await expect(trigger).toBeFocused();
	await page.getByRole("button", { name: "Share 0" }).click();
	await expect(dialog.getByLabel("投稿のURL")).toHaveValue(
		`${SITE_ORIGIN}/bits/b0/`,
	);
	await expect(dialog.getByRole("status")).toBeEmpty();
	await dialog.getByRole("button", { name: "閉じる" }).click();
	await expect(dialog).toHaveCount(0);
});

test("native sharing handles cancellation and a blocked clipboard on a narrow screen", async ({
	page,
}) => {
	await sampleList(page);
	await page.setViewportSize({ width: 320, height: 560 });
	await page.emulateMedia({ colorScheme: "dark" });
	await page.addInitScript(() => {
		Object.defineProperty(navigator, "clipboard", {
			value: {
				writeText: async () => {
					throw new DOMException("Blocked", "NotAllowedError");
				},
			},
		});
		Object.defineProperty(navigator, "canShare", { value: () => true });
		let calls = 0;
		Object.defineProperty(navigator, "share", {
			value: async (data: ShareData) => {
				document.documentElement.dataset.shared = JSON.stringify(data);
				if (++calls === 1) throw new DOMException("Cancelled", "AbortError");
				if (calls === 2) throw new DOMException("Failed", "NotAllowedError");
			},
		});
	});
	await page.goto("/en/bits/");
	await page.getByRole("button", { name: "Share 0" }).click();
	const dialog = page.getByRole("dialog", { name: "Share this bit" });
	const native = dialog.getByRole("button", { name: "Share with other apps" });
	await expect(native).toBeVisible();
	expect(
		await dialog.evaluate(
			(el) =>
				el.scrollWidth <= el.clientWidth &&
				el.getBoundingClientRect().right <= innerWidth,
		),
	).toBe(true);
	await native.click();
	await expect(dialog).toBeVisible();
	await expect(dialog.getByRole("status")).toBeEmpty();
	await expect(page.locator("html")).toHaveAttribute(
		"data-shared",
		JSON.stringify({ title: "Bit 0", url: `${SITE_ORIGIN}/bits/b0/` }),
	);
	await native.click();
	await expect(dialog.getByRole("status")).toContainText("Couldn’t share");
	await dialog.getByRole("button", { name: "Copy" }).click();
	await expect(dialog.getByRole("status")).toContainText("manually");
	await expect(dialog.getByLabel("Permalink")).toBeFocused();
	await page.setViewportSize({ width: 568, height: 320 });
	await expect
		.poll(() =>
			dialog.evaluate((el) => {
				const box = el.getBoundingClientRect();
				return box.top >= 0 && box.bottom <= innerHeight;
			}),
		)
		.toBe(true);
	await dialog.getByRole("status").scrollIntoViewIfNeeded();
	await expect(dialog.getByRole("status")).toBeInViewport();
	await native.click();
	await expect(dialog).toHaveCount(0);
});

test("Pagefind indexes only Bit permalinks available in the selected language", async ({
	page,
}) => {
	await page.goto("/bits/");
	await page.waitForFunction(() => !!window.pagefind);
	for (const locale of locales) {
		const indexed = await page.evaluate(async (language) => {
			if (!window.pagefind) throw new Error("Missing Pagefind index");
			const { results } = await window.pagefind.search(null, {
				filters: { language },
			});
			const data = await Promise.all(results.map((item) => item.data()));
			return data
				.filter((item) => /^\/(?:en\/)?bits\//.test(item.url))
				.map((item) => [item.url, item.meta.title])
				.sort();
		}, locale);
		expect(indexed).toEqual(
			bits
				.flatMap(({ slug, ...versions }) => {
					const version = versions[locale];
					return version
						? [[bitUrl(slug, locale).pathname, version.title.trim()]]
						: [];
				})
				.sort(),
		);
	}
});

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
	test("published Bits share the same reaction identity across list, detail and languages", async ({
		page,
	}) => {
		// This also exercises a normal static build when the Worker is disabled.
		const batches: string[][] = [];
		let offline = false;
		await page.route("**/api/bits/reactions?*", async (route) => {
			const ids =
				new URL(route.request().url()).searchParams.get("ids")?.split(",") ??
				[];
			batches.push(ids);
			if (offline)
				return route.fulfill({ status: 503, json: { error: "unavailable" } });
			return route.fulfill({
				json: {
					items: ids.map((id) => ({
						...reactionItem(0, { heart: 1 }, ["heart"]),
						id,
					})),
				},
			});
		});
		await page.goto("/bits/");
		const thread = page.locator(`article[data-bit="${first.slug}"]`);
		const id = await thread.getAttribute("data-bit-id");
		const host = thread.locator("[data-bit-reactions]");
		const enabled = (await host.count()) === 1;
		if (enabled) {
			await expect(
				thread.getByRole("button", { name: "好き、1件", pressed: true }),
			).toBeVisible();
			expect(batches[0]).toContain(id);
			offline = true;
		}
		await thread.locator("header h2 a").click();
		await expect(thread.locator("header h1")).toBeVisible();
		await expect(host).toHaveCount(Number(enabled));
		if (enabled) {
			await expect(host.getByRole("status")).toContainText("利用できません");
			await expect(host.getByRole("group")).toHaveCount(0);
			await expect(thread.locator("button[data-share-url]")).toBeVisible();
			offline = false;
			await host.getByRole("button", { name: "再読み込み" }).click();
			await expect(
				host.getByRole("button", { name: "好き、1件", pressed: true }),
			).toBeVisible();
		}
		await page.locator('.language-switch a[hreflang="en"]').click();
		await expect(page).toHaveURL(bitUrl(first.slug, "en").pathname);
		await expect(thread.locator("header h1")).toBeVisible();
		await expect(host).toHaveCount(Number(enabled));
		if (enabled) {
			await expect(
				host.getByRole("button", { name: "Love, 1 reaction", pressed: true }),
			).toBeVisible();
			expect(batches.slice(1)).toEqual([[id], [id], [id]]);
		} else {
			await expect(thread.locator("button[data-share-url]")).toBeVisible();
			expect(batches).toEqual([]);
		}
	});

	for (const locale of locales) {
		test(`a published Bit keeps its profile avatar and canonical share link after Swup visits: ${locale}`, async ({
			page,
		}) => {
			const pathname = bitUrl(first.slug, locale).pathname;
			const canonical = bitUrl(first.slug, first[locale] ? locale : "ja").href;
			await page.goto(locale === "en" ? "/en/" : "/");
			await expect(page.locator("html")).toHaveClass(/\bswup-enabled\b/);
			const profileSrc = await page
				.locator('#sidebar a[href$="/about/"] img')
				.getAttribute("src");
			if (!profileSrc) throw new Error("Missing profile avatar");
			await page
				.locator(".content-tabs")
				.getByRole("link", { name: "Bits" })
				.click();
			const card = page.locator(`article[data-bit="${first.slug}"]`);
			for (const view of ["list", "detail", "revisit"]) {
				if (view === "detail") {
					await card.locator("header h2 a").click();
					await expect(page).toHaveURL(pathname);
					await expect(card.locator("header h1")).toBeVisible();
				}
				if (view === "revisit") {
					await page.goBack();
					await expect(card.locator("header h2")).toBeVisible();
				}
				const author = card.locator("header .bit-author");
				await expect(author).toHaveText("necofuryai");
				const avatar = author.locator("img");
				await expect(avatar).toBeVisible();
				await expect(avatar).toHaveAttribute("src", profileSrc);
				await expect(avatar).toHaveAttribute("alt", "");
				await card.locator("button[data-share-url]").click();
				const dialog = page.getByRole("dialog");
				await expect(dialog.getByRole("textbox")).toHaveValue(canonical);
				await expect(
					dialog.getByRole("link", { name: "X", exact: true }),
				).toHaveAttribute("href", /x\.com\/intent\/tweet\?/);
				await page.keyboard.press("Escape");
				await expect(dialog).toHaveCount(0);
			}
		});
	}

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
			await expect(card.locator("[data-bit-reactions] button")).toHaveCount(0);
			await card.locator("header h2 a").click();
			await expect(page).toHaveURL(bitUrl(first.slug, "en").pathname);
			await expect(card.locator("[data-bit-part]:visible")).toHaveCount(count);
			await expect(card.locator("[data-bit-reactions] button")).toHaveCount(0);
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
