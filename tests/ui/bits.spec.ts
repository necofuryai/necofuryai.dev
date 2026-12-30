import { expect } from "@playwright/test";
import { PAGE_SIZE } from "../../src/constants/constants";
import { mockUrlCopy, reactionItem, sampleList, test } from "./bit-fixture";
import { bits, bitUrl, locales, SITE_ORIGIN } from "./routes";

test("the content links switch between posts and Bits without replacing the document", async ({
	page,
}) => {
	await page.goto("/");
	await expect(page.locator("html")).toHaveClass(/\bswup-enabled\b/);
	await page.evaluate(() =>
		document.documentElement.setAttribute("data-bits-test", ""),
	);
	const description = page.locator('meta[name="description"]');
	const homeDescription = await description.getAttribute("content");
	if (!homeDescription) throw new Error("Missing home description");
	const tabs = page.locator("main .content-tabs");
	await expect(tabs.locator("[aria-current]")).toHaveText("記事");
	await tabs.getByRole("link", { name: "Bits" }).click();
	await expect(page).toHaveURL("/bits/");
	await expect(description).toHaveAttribute("content", /短い|短文/);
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
	await expect(description).toHaveAttribute("content", homeDescription);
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
	await expect(
		page.locator('article[data-bit="b0"] button[data-share-url]'),
	).toBeVisible();
	expect(apiCalls).toEqual([]);
});

test("Share invokes the device directly for the selected Bit without canShare", async ({
	page,
}) => {
	await sampleList(page);
	await page.addInitScript(() => {
		Object.defineProperty(navigator, "canShare", { value: undefined });
		let calls = 0;
		Object.defineProperty(navigator, "share", {
			value: async (data: ShareData) => {
				document.documentElement.dataset.shared = JSON.stringify({
					calls: ++calls,
					data,
				});
			},
		});
	});
	await page.goto("/");
	await expect(page.locator("html")).toHaveClass(/\bswup-enabled\b/);
	await page
		.locator(".content-tabs")
		.getByRole("link", { name: "Bits" })
		.click();
	await page.getByRole("button", { name: "Go", exact: true }).click();
	await page.getByLabel("投稿の並び順").selectOption("oldest");
	await expect(page).toHaveURL("/bits/?tag=Go&sort=oldest");
	const trigger = page.getByRole("button", { name: "「Bit 2」を共有" });
	await expect(trigger).toHaveText("共有");
	await trigger.press("Enter");
	await expect(page.locator("html")).toHaveAttribute(
		"data-shared",
		JSON.stringify({
			calls: 1,
			data: { title: "Bit 2", text: `Bit 2\n${SITE_ORIGIN}/bits/b2/` },
		}),
	);
	await expect(trigger).not.toHaveAttribute("aria-haspopup");
	await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("when canShare rejects the data and the clipboard is unavailable, the URL is selectable", async ({
	page,
}) => {
	await sampleList(page);
	await page.addInitScript(() => {
		Object.defineProperty(navigator, "canShare", { value: () => false });
		Object.defineProperty(navigator, "share", {
			value: async () => {
				document.documentElement.dataset.shared = "unexpected";
			},
		});
		Object.defineProperty(navigator, "clipboard", { value: undefined });
	});
	await page.goto("/bits/");
	const card = page.locator('article[data-bit="b0"]');
	const trigger = card.getByRole("button", { name: "「Bit 0」のURLをコピー" });
	await expect(trigger).toHaveText("URLをコピー");
	await trigger.click();
	await expect(page.locator("html")).not.toHaveAttribute("data-shared");
	await expect(card.getByRole("textbox")).toHaveValue(
		`${SITE_ORIGIN}/bits/b0/`,
	);
	await expect(card.getByRole("textbox")).toBeFocused();
	await expect(card).toContainText("URLを選択してコピーしてください");
	await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("without Web Share, one press copies just the selected Bit's canonical URL", async ({
	page,
}) => {
	await sampleList(page);
	await mockUrlCopy(page);
	await page.goto("/bits/?tag=Go&sort=oldest");
	const copy = page.getByRole("button", { name: "「Bit 2」のURLをコピー" });
	const other = page.getByRole("button", { name: "「Bit 0」のURLをコピー" });
	await expect(copy).toHaveText("URLをコピー");
	await expect(copy).not.toHaveAttribute("aria-haspopup");
	await expect(page.getByRole("button", { name: /を共有/ })).toHaveCount(0);
	await copy.press("Enter");
	await expect(page.locator("html")).toHaveAttribute(
		"data-copied",
		`${SITE_ORIGIN}/bits/b2/`,
	);
	await expect(copy).toHaveText("コピーしました");
	await expect(copy).toBeFocused();
	await expect(other).toHaveText("URLをコピー");
	await other.click();
	await expect(page.locator("html")).toHaveAttribute(
		"data-copied",
		`${SITE_ORIGIN}/bits/b0/`,
	);
	await expect(page.getByRole("dialog")).toHaveCount(0);
	await expect(copy).toHaveText("URLをコピー");
});

test("cancelling keeps Share, a failure offers Copy URL, and a blocked clipboard allows manual copying", async ({
	page,
}) => {
	await sampleList(page);
	await page.setViewportSize({ width: 320, height: 560 });
	await page.emulateMedia({ colorScheme: "dark" });
	await page.addInitScript(() => {
		Object.defineProperty(navigator, "clipboard", {
			value: {
				writeText: async (url: string) => {
					document.documentElement.dataset.attempted = url;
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
				throw new DOMException("Failed", "NotAllowedError");
			},
		});
	});
	await page.goto("/en/bits/");
	const card = page.locator('article[data-bit="b0"]');
	const share = card.getByRole("button", { name: "Share “Bit 0”" });
	const url = `${SITE_ORIGIN}/bits/b0/`;
	await share.click();
	await expect(page.locator("html")).toHaveAttribute(
		"data-shared",
		JSON.stringify({ title: "Bit 0", text: `Bit 0\n${url}` }),
	);
	await expect(share).toHaveText("Share");
	await expect(card).not.toContainText("Couldn’t share");
	await share.press("Enter");
	const copy = card.getByRole("button", { name: "Copy URL for “Bit 0”" });
	await expect(copy).toHaveText("Copy URL");
	await expect(copy).toBeFocused();
	await expect(card).toContainText("Couldn’t share");
	await expect(page.locator("html")).not.toHaveAttribute("data-attempted");
	await expect(
		page.getByRole("button", { name: "Share “Bit 1”" }),
	).toBeVisible();
	await copy.click();
	await expect(page.locator("html")).toHaveAttribute("data-attempted", url);
	await expect(card).toContainText("manually");
	const input = card.getByRole("textbox");
	await expect(input).toHaveValue(url);
	await expect(input).toBeFocused();
	expect(
		await input.evaluate((el: HTMLInputElement) => [
			el.selectionStart,
			el.selectionEnd,
		]),
	).toEqual([0, url.length]);
	await expect(page.getByRole("dialog")).toHaveCount(0);
	expect(await card.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
		true,
	);
});

test("Pagefind indexes only Bit permalinks available in the selected language", async ({
	page,
}) => {
	await page.goto("/bits/");
	await page.locator("#site-search-desktop").focus();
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
	await expect(
		page
			.getByRole("group", { name: "タグで絞り込む" })
			.locator("button span:first-child"),
	).toHaveText(["AWS", "Go", "C++", "日本語 & #1"]);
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

test("pins are filtered and paginated once, with the same order after a Swup return", async ({
	page,
}) => {
	await sampleList(page, { pinned: [2, PAGE_SIZE] });
	await page.goto("/bits/");
	await expect(page.locator("html")).toHaveClass(/swup-enabled/);
	const visible = page.locator("article[data-bit]:visible h2");
	const originals = Array.from({ length: PAGE_SIZE + 1 }, (_, i) => i);
	const titles = (indices: number[]) => indices.map((i) => `Bit ${i}`);
	const pinned = [2, PAGE_SIZE];
	const order = [...pinned, ...originals.filter((i) => !pinned.includes(i))];
	await expect(visible).toHaveText(titles(order.slice(0, PAGE_SIZE)));
	await page.getByRole("link", { name: "次のページ" }).click();
	await expect(page).toHaveURL("/bits/?page=2");
	await expect(visible).toHaveText(titles(order.slice(PAGE_SIZE)));
	await page.goBack();
	await expect(visible).toHaveText(titles(order.slice(0, PAGE_SIZE)));
	await page.getByLabel("投稿の並び順").selectOption("oldest");
	await expect(visible).toHaveText(
		titles(originals.toReversed().slice(0, PAGE_SIZE)),
	);
	await page.getByLabel("投稿の並び順").selectOption("newest");
	await page.getByRole("button", { name: "AWS", exact: true }).click();
	await expect(visible).toHaveText(titles([0, 1]));
	await page.getByRole("button", { name: "Go", exact: true }).click();
	await expect(visible).toHaveText(titles([2, 0, 1]));
	await page.getByLabel("タグの一致条件").selectOption("all");
	await expect(visible).toHaveText(titles([0]));
});

const first = bits
	.filter((item) => item.ja)
	.sort(
		(a, b) =>
			Number(b.ja?.pinned) - Number(a.ja?.pinned) ||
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
		test(`the latest Bits links open a thread and return without fetching reactions on home: ${locale}`, async ({
			page,
		}) => {
			const home = locale === "ja" ? "/" : "/en/";
			const requests: string[] = [];
			await page.route("**/api/bits/**", (route) => {
				requests.push(route.request().url());
				return route.fulfill({ status: 503, json: { error: "unavailable" } });
			});
			await page.setViewportSize({ width: 320, height: 700 });
			await page.emulateMedia({ colorScheme: "dark" });
			await page.goto(home);
			await expect(page.locator("html")).toHaveClass(/swup-enabled/);
			const latest = page.locator("#latest-bits a").first();
			await expect(latest).toBeVisible();
			expect(
				await page
					.locator("#latest-bits")
					.evaluate((el) => el.scrollWidth <= el.clientWidth),
			).toBe(true);
			expect(requests).toEqual([]);
			const title = await latest.locator("[lang]").innerText();
			const path = await latest.getAttribute("href");
			if (!path) throw new Error("Missing latest Bit link");
			await page.evaluate(() =>
				document.documentElement.setAttribute("data-bit-home", "yes"),
			);
			await latest.click();
			await expect(page).toHaveURL(path);
			await expect(page.locator("article[data-bit] h1")).toHaveText(title);
			await expect(page.locator("#latest-bits")).toHaveCount(0);
			const detailRequests = await page
				.locator("article[data-bit] [data-bit-reactions]")
				.count();
			await expect.poll(() => requests.length).toBe(detailRequests);
			await page.goBack();
			await expect(page).toHaveURL(home);
			await expect(latest).toBeVisible();
			await expect(page.locator("html")).toHaveAttribute(
				"data-bit-home",
				"yes",
			);
			expect(requests).toHaveLength(detailRequests);
		});

		test(`a published Bit keeps its profile avatar and canonical share link after Swup visits: ${locale}`, async ({
			page,
		}) => {
			const pathname = bitUrl(first.slug, locale).pathname;
			const canonical = bitUrl(first.slug, first[locale] ? locale : "ja").href;
			await mockUrlCopy(page);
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
				await expect(avatar).toHaveAttribute(
					"sizes",
					"(min-width: 48rem) 28px, 24.5px",
				);
				await avatar.evaluate((img: HTMLImageElement) => img.decode());
				expect(
					await avatar.evaluate((img: HTMLImageElement) =>
						img.srcset
							.split(",")
							.map((candidate) => candidate.trim().split(/\s+/)[1]),
					),
				).toEqual(["28w", "56w", "84w"]);
				const copy = card.locator("button[data-share-url]");
				await expect(copy).toHaveText(
					locale === "ja" ? "URLをコピー" : "Copy URL",
				);
				await expect(copy.locator("svg:visible")).toHaveCount(1);
				await page.evaluate(() =>
					document.documentElement.removeAttribute("data-copied"),
				);
				await copy.click();
				await expect(page.locator("html")).toHaveAttribute(
					"data-copied",
					canonical,
				);
				await expect(page.getByRole("dialog")).toHaveCount(0);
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
