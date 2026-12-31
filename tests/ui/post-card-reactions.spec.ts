import { expect, type Page } from "@playwright/test";
import { reactionItem, test } from "./bit-fixture";
import { type Locale, locales, posts, postUrl } from "./routes";

async function openList(
	page: Page,
	locale: Locale,
	first: () => ReturnType<typeof reactionItem> | null,
) {
	const calls: string[] = [];
	await page.route("/api/posts/**", (route) => {
		const request = route.request();
		const url = new URL(request.url());
		calls.push(`${request.method()} ${url.pathname}${url.search}`);
		const item = first();
		if (!item) return route.fulfill({ status: 503 });
		const ids = url.searchParams.get("ids")?.split(",");
		const items = ids?.map((id, index) => ({
			...(index === 0 ? item : reactionItem(index)),
			id,
		}));
		return route.fulfill({ json: { items } });
	});
	await page.goto(locale === "ja" ? "/" : "/en/");
	const groups = page.locator("main ul[data-post-reaction-counts]");
	// Derive the batch from this page's post links and Japanese manuscripts.
	const paths = await page
		.locator('main h2 a[href*="/posts/"]')
		.evaluateAll((links: HTMLAnchorElement[]) =>
			links.map((link) => link.pathname),
		);
	const ids = paths.flatMap((path) => {
		const post = posts.find(
			({ slug }) => postUrl(slug, locale).pathname === path,
		);
		return post?.ja?.reactionId ?? [];
	});
	const flag = process.env.PUBLIC_BITS_REACTIONS;
	const enabled =
		flag === undefined ? (await groups.count()) > 0 : flag === "true";
	expect(
		await groups.evaluateAll((lists) =>
			lists.map((list) => list.getAttribute("data-post-reaction-counts")),
		),
	).toEqual(enabled ? ids : []);
	if (!enabled || !ids.length) {
		expect(calls).toEqual([]);
		return;
	}
	const read = `GET /api/posts/reactions?ids=${ids.join(",")}`;
	return { groups, calls, read };
}

for (const locale of locales) {
	test(`post cards show positive counts without controls (${locale})`, async ({
		page,
	}) => {
		const en = locale === "en";
		if (en) {
			await page.setViewportSize({ width: 320, height: 640 });
			await page.emulateMedia({ colorScheme: "dark" });
		}
		const counts = { thumbs_up: 1, heart: 12345, eyes: 4, bulb: 32, rocket: 8 };
		const list = await openList(page, locale, () =>
			reactionItem(0, counts, ["heart"]),
		);
		if (!list) return;
		const { groups, calls, read } = list;
		const group = groups.first();
		await expect(group).toBeVisible();
		await expect(group).toHaveAccessibleName(en ? "Reactions" : "リアクション");
		const items = group.getByRole("listitem");
		await expect(items).toHaveCount(5);
		await expect(items.locator('[aria-hidden="true"]')).toHaveText([
			/^👍\s*1$/,
			/^❤️\s*12,345$/,
			/^👀\s*4$/,
			/^💡\s*32$/,
			/^🚀\s*8$/,
		]);
		await expect(items.first().locator(".sr-only")).toHaveText(
			en ? "Like, 1 reaction" : "いいね、1件",
		);
		await expect(items.nth(1).locator(".sr-only")).toHaveText(
			en ? "Love, 12345 reactions" : "好き、12345件",
		);
		await expect(groups.locator("button, a, [aria-pressed]")).toHaveCount(0);
		await expect(groups.filter({ visible: true })).toHaveCount(1);
		if (en) await expect(page.locator("html")).toHaveClass(/\bdark\b/);
		expect(
			await items.evaluateAll((elements) =>
				elements.every((el) => {
					const box = el.getBoundingClientRect();
					return (
						box.left >= 0 &&
						box.right <= innerWidth &&
						el.scrollWidth <= el.clientWidth
					);
				}),
			),
		).toBe(true);
		expect(calls).toEqual([read]);
	});
}

test("Swup refreshes post counts after zero totals and failed reads", async ({
	page,
}) => {
	let total: number | null = 2;
	const list = await openList(page, "ja", () =>
		total === null ? null : reactionItem(0, { heart: total }),
	);
	if (!list) return;
	const { groups, calls, read } = list;
	const root = page.locator("html");
	await expect(root).toHaveClass(/swup-enabled/);
	await root.evaluate((el) => el.setAttribute("data-card-visit", ""));
	await expect(groups.first()).toContainText("好き、2件");
	for (const next of [0, null, 3]) {
		await page.locator('#navbar a[href="/archive/"]:visible').click();
		await expect(page).toHaveURL("/archive/");
		await expect(groups).toHaveCount(0);
		total = next;
		const response = page.waitForResponse("**/api/posts/reactions?*");
		await page.goBack();
		await (await response).finished();
		await expect(page).toHaveURL("/");
		await expect(root).toHaveAttribute("data-card-visit", "");
		await expect(groups.first()).toBeAttached();
		if (total) await expect(groups.first()).toContainText(`好き、${total}件`);
		else await expect(groups.first()).toBeHidden();
	}
	expect(calls).toEqual([read, read, read, read]);
});
