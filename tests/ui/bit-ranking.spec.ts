import { expect, type Page } from "@playwright/test";
import { PAGE_SIZE } from "../../src/constants/constants";
import {
	bitId,
	mockUrlCopy,
	reactionItem,
	sampleList,
	test,
} from "./bit-fixture";
import { SITE_ORIGIN } from "./routes";

const newest = Array.from({ length: PAGE_SIZE }, (_, index) => index);
// The most popular Bit begins on page two. Neither date order matches the API.
const popular = [PAGE_SIZE, ...newest.slice(1), 0];
const count = (index: number) => popular.length - popular.indexOf(index);
const titles = (indices: number[]) => indices.map((index) => `Bit ${index}`);

function ranking(query: string, order: number[], page = 1) {
	const offset = (page - 1) * PAGE_SIZE;
	return {
		path: `ranking?${query}&page=${page}`,
		json: {
			items: order.slice(offset, offset + PAGE_SIZE).map((index) => ({
				id: bitId(index),
				count: count(index),
			})),
			total: order.length,
			pageSize: PAGE_SIZE,
			page,
		},
	};
}

function batch(indices: number[]) {
	return {
		path: `reactions?ids=${indices.map(bitId).join(",")}`,
		json: {
			items: indices.map((index) =>
				reactionItem(index, { heart: count(index) }),
			),
		},
	};
}

// Check the complete request sequence, including extra reads for hidden cards
// or for the provisional date order while a ranking is loading.
async function mockReads(
	page: Page,
	...reads: { path: string; json?: object }[]
) {
	const requests: string[] = [];
	await page.route("/api/bits/**", async (route) => {
		const request = route.request();
		const { pathname, search } = new URL(request.url());
		const reply = reads[requests.length];
		requests.push(`${request.method()} ${pathname}${search}`);
		if (reply?.json) return route.fulfill({ json: reply.json });
		return route.fulfill({ status: 503, json: { error: "unavailable" } });
	});
	return () =>
		expect(requests).toEqual(reads.map(({ path }) => `GET /api/bits/${path}`));
}

test("Bits rank before pagination and load one reaction batch per visible page", async ({
	page,
}) => {
	await sampleList(page, { reactions: true });
	const first = popular.slice(0, PAGE_SIZE);
	const checkReads = await mockReads(
		page,
		batch(newest),
		ranking("match=any", popular),
		batch(first),
		ranking("match=any", popular, 2),
		batch([0]),
	);
	await page.goto("/bits/");
	const titlesInView = page.locator("article[data-bit]:visible h2");
	const add = page.getByRole("button", {
		name: "「Bit 0」にリアクションを追加",
	});
	await expect(add).toBeVisible();
	await expect(titlesInView).toHaveText(titles(newest));
	await page
		.getByLabel("投稿の並び順")
		.selectOption({ label: "リアクションの多い順" });
	await expect(page).toHaveURL("/bits/?sort=popular");
	await expect(titlesInView).toHaveText(titles(first));
	await expect(
		page.getByRole("button", { name: `好き、${count(PAGE_SIZE)}件` }),
	).toBeVisible();
	await page.getByRole("link", { name: "次のページ" }).click();
	await expect(page).toHaveURL("/bits/?sort=popular&page=2");
	await expect(titlesInView).toHaveText(["Bit 0"]);
	await expect(add).toBeVisible();
	checkReads();
});

test("the reaction batch follows pins and popular order follows the Worker", async ({
	page,
}) => {
	await sampleList(page, { reactions: true, pinned: [2, PAGE_SIZE] });
	const pinned = [2, PAGE_SIZE, ...newest.filter((i) => i !== 2)].slice(
		0,
		PAGE_SIZE,
	);
	const ranked = popular.slice(0, PAGE_SIZE);
	const checkReads = await mockReads(
		page,
		batch(pinned),
		ranking("match=any", popular),
		batch(ranked),
		batch(pinned),
		{ path: "ranking?match=any&page=1" },
	);
	await page.goto("/bits/");
	const visible = page.locator("article[data-bit]:visible h2");
	const add = page.getByRole("button", {
		name: "「Bit 0」にリアクションを追加",
	});
	await expect(add).toBeVisible();
	await expect(visible).toHaveText(titles(pinned));
	const sort = page.getByLabel("投稿の並び順");
	await sort.selectOption("popular");
	await expect(visible).toHaveText(titles(ranked));
	await expect(add).toHaveCount(0);
	await sort.selectOption("newest");
	await expect(add).toBeVisible();
	await expect(visible).toHaveText(titles(pinned));
	await sort.selectOption("popular");
	await expect(
		page.getByText(
			"リアクションを取得できないため、新しい順に表示しています。",
		),
	).toBeVisible();
	await expect(sort).toHaveValue("newest");
	await expect(visible).toHaveText(titles(pinned));
	checkReads();
});

test("a late ranking cannot replace a newer tag match on the English list", async ({
	page,
}) => {
	await sampleList(page, { reactions: true });
	const checkReads = await mockReads(
		page,
		batch([0]),
		ranking("tag=Go&tag=AWS&match=all", [0]),
		ranking("tag=Go&tag=AWS&match=any", [1, 2, 0]),
		batch([1, 2, 0]),
	);
	await page.goto("/en/bits/?tag=Go&tag=AWS&match=all");
	await expect(
		page.getByRole("button", { name: "Add a reaction to “Bit 0”" }),
	).toBeVisible();
	// Hold a fully read response so cancellation cannot mask a stale update.
	const pending = await page.evaluateHandle(() => {
		const started = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		const json = Response.prototype.json;
		Response.prototype.json = async function () {
			const value = await json.call(this);
			if (this.url.includes("/api/bits/ranking?")) {
				Response.prototype.json = json;
				started.resolve();
				await release.promise;
			}
			return value;
		};
		return { started: started.promise, release: release.resolve };
	});
	const sort = page.getByLabel("Sort bits");
	await sort.selectOption({ label: "Most reactions" });
	await pending.evaluate(({ started }) => started);
	// Changing only the tag display order must not restart the request.
	await page.getByLabel("Sort tags").selectOption("count");
	await page.getByLabel("Match tags").selectOption("any");
	await expect(
		page.getByRole("button", { name: "Add a reaction to “Bit 1”" }),
	).toBeVisible();
	await pending.evaluate(async ({ release }) => {
		release();
		await new Promise<void>((resolve) =>
			requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
		);
	});
	const search = "?tag=Go&tag=AWS&sort=popular&tagSort=count";
	await expect(page).toHaveURL(`/en/bits/${search}`);
	await expect(
		page.locator('.language-switch a[hreflang="ja"]'),
	).toHaveAttribute("href", `/bits/${search}`);
	await expect(sort).toHaveValue("popular");
	await expect(page.locator("article[data-bit]:visible h2")).toHaveText(
		titles([1, 2, 0]),
	);
	checkReads();
});

test("an unavailable ranking preserves reading, filters and sharing while reactions can be retried", async ({
	page,
}) => {
	await sampleList(page, { reactions: true });
	await mockUrlCopy(page);
	const checkReads = await mockReads(
		page,
		{ path: "ranking?tag=Go&match=any&page=1" },
		batch([0, 1, 2]),
	);
	await page.goto("/bits/?tag=Go&sort=popular&tagSort=count");
	await expect(
		page.getByText(
			"リアクションを取得できないため、新しい順に表示しています。",
		),
	).toBeVisible();
	await expect(page).toHaveURL("/bits/?tag=Go&tagSort=count");
	const sort = page.getByLabel("投稿の並び順");
	const option = sort.locator('option[value="popular"]:enabled:not([hidden])');
	await expect(sort).toHaveValue("newest");
	await expect(option).toHaveCount(0);
	const cards = page.locator("article[data-bit]:visible");
	await expect(cards.locator("h2")).toHaveText(titles([0, 2]));
	await expect(cards.locator("[data-bit-reactions]")).toHaveText(["", ""]);
	await cards.first().locator("summary").click();
	await expect(cards.first().getByText("Next 0")).toBeVisible();
	await page.getByRole("button", { name: "「Bit 0」のURLをコピー" }).click();
	await expect(page.locator("html")).toHaveAttribute(
		"data-copied",
		`${SITE_ORIGIN}/bits/b0/`,
	);
	await page.getByRole("button", { name: "AWS", exact: true }).click();
	await expect(page).toHaveURL("/bits/?tag=Go&tag=AWS&tagSort=count");
	await expect(cards.locator("h2")).toHaveText(titles([0, 1, 2]));
	const retry = page.getByRole("button", { name: "再読み込み" });
	await retry.click();
	await expect(page.getByRole("button", { name: "好き、1件" })).toBeVisible();
	await expect(retry).toHaveCount(0);
	await expect(sort).toHaveValue("newest");
	await expect(option).toHaveCount(1);
	checkReads();
});

test("a failed count batch also drops the ranking without showing zero votes", async ({
	page,
}) => {
	await sampleList(page, { reactions: true });
	const checkReads = await mockReads(
		page,
		ranking("tag=Go&match=any", [2, 0]),
		{ path: batch([2, 0]).path },
	);
	await page.goto("/en/bits/?tag=Go&sort=popular");
	await expect(
		page.getByText("Reactions are unavailable. Showing the newest bits first."),
	).toBeVisible();
	await expect(page).toHaveURL("/en/bits/?tag=Go");
	await expect(page.getByLabel("Sort bits")).toHaveValue("newest");
	await expect(page.locator("article[data-bit]:visible h2")).toHaveText(
		titles([0, 2]),
	);
	await expect(page.locator("article:visible [data-bit-reactions]")).toHaveText(
		["", ""],
	);
	await expect(
		page.getByRole("button", { name: "Reload reactions" }),
	).toBeVisible();
	checkReads();
});

test("a write that moves a Bit off the current page preserves keyboard access", async ({
	page,
}) => {
	await sampleList(page, { reactions: true });
	const release = Promise.withResolvers<void>();
	const oldest = PAGE_SIZE;
	const first = [oldest, ...newest.slice(0, -1)];
	let removed = false;
	const calls: string[] = [];
	await page.route("**/api/bits/**", async (route) => {
		const req = route.request();
		const { pathname } = new URL(req.url());
		calls.push(`${req.method()} ${pathname}`);
		if (req.method() === "DELETE") {
			removed = true;
			return route.fulfill({ json: reactionItem(oldest) });
		}
		const ids = removed ? newest : first;
		const votes = (i: number) => Number(i === oldest);
		if (pathname.endsWith("/ranking")) {
			return route.fulfill({
				json: {
					items: ids.map((i) => ({ id: bitId(i), count: votes(i) })),
					page: 1,
					pageSize: PAGE_SIZE,
					total: PAGE_SIZE + 1,
				},
			});
		}
		if (removed) await release.promise;
		await route.fulfill({
			json: {
				items: ids.map((i) =>
					reactionItem(i, { heart: votes(i) }, votes(i) ? ["heart"] : []),
				),
			},
		});
	});
	await page.goto("/bits/?sort=popular");
	const thread = page.locator(`article[data-bit="b${oldest}"]`);
	const add = thread.getByRole("button", { name: /リアクションを追加/ });
	try {
		await thread.getByRole("button", { name: "好き、1件" }).press("Enter");
		await expect(add).toBeFocused();
		await expect(add).toBeDisabled();
		await add.press("Enter");
		await expect(page.getByRole("dialog")).toHaveCount(0);
	} finally {
		release.resolve();
	}
	await expect(thread).toBeHidden();
	await expect(page.getByLabel("投稿の並び順")).toBeFocused();
	await expect(page.getByText(/投稿が別のページに移動/)).toHaveCount(1);
	await expect(
		page.getByRole("button", { name: "「Bit 0」にリアクションを追加" }),
	).toBeEnabled();
	expect(calls).toEqual([
		"GET /api/bits/ranking",
		"GET /api/bits/reactions",
		`DELETE /api/bits/${bitId(oldest)}/reactions/heart`,
		"GET /api/bits/ranking",
		"GET /api/bits/reactions",
	]);
});
